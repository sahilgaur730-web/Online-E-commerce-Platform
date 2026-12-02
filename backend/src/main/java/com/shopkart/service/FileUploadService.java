package com.shopkart.service;

import com.shopkart.exception.BadRequestException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Media upload service enforcing size limits, image magic-byte signatures, extension matching,
 * path-traversal normalization, and audit logging.
 */
@Service
public class FileUploadService {

    private static final Logger log = LoggerFactory.getLogger(FileUploadService.class);

    @Value("${upload.dir:uploads}")
    private String uploadDir;

    @Value("${storage.cloudinary.cloud-name:}")
    private String cloudinaryCloudName;

    @Value("${storage.s3.bucket:}")
    private String s3Bucket;

    private final AuditService auditService;

    public FileUploadService(AuditService auditService) {
        this.auditService = auditService;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setStorageProperties(com.shopkart.config.properties.StorageProperties storageProperties) {
        if (storageProperties != null && storageProperties.getDir() != null) {
            this.uploadDir = storageProperties.getDir();
        }
    }

    public Map<String, Object> uploadFile(MultipartFile file, String uploaderEmail) {
        if (file == null || file.isEmpty()) {
            throw new BadRequestException("Uploaded file cannot be empty");
        }

        long maxBytes = 10L * 1024 * 1024; // 10MB
        if (file.getSize() > maxBytes) {
            throw new BadRequestException("File size exceeds 10MB maximum limit");
        }

        String contentType = file.getContentType();
        if (contentType == null || (!contentType.startsWith("image/") &&
                !contentType.equals("application/octet-stream"))) {
            throw new BadRequestException("Only image files (JPEG, PNG, WEBP, GIF) are allowed");
        }

        // Validate image magic bytes for ALL uploads to prevent MIME spoofing and arbitrary binaries
        final String detectedFormat;
        try {
            byte[] header = file.getInputStream().readNBytes(12);
            detectedFormat = detectImageFormat(header);
            if (detectedFormat == null) {
                throw new BadRequestException("File content signature does not match a valid image format");
            }
        } catch (BadRequestException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BadRequestException("Could not verify file integrity");
        }

        String originalFilename = file.getOriginalFilename();
        String extension;
        if (originalFilename != null && originalFilename.contains(".")) {
            extension = originalFilename.substring(originalFilename.lastIndexOf(".")).toLowerCase();
            if (!extension.matches("^\\.(jpg|jpeg|png|webp|gif)$")) {
                throw new BadRequestException("Invalid image extension: " + extension + ". Allowed: .jpg, .jpeg, .png, .webp, .gif");
            }
            if (!isExtensionMatchingFormat(extension, detectedFormat)) {
                throw new BadRequestException("File content format does not match declared file extension");
            }
        } else {
            extension = canonicalExtensionForFormat(detectedFormat);
        }

        String safeFilename = UUID.randomUUID().toString() + extension;

        try {
            Path targetDir = Paths.get(uploadDir).toAbsolutePath().normalize();
            if (!Files.exists(targetDir)) {
                Files.createDirectories(targetDir);
            }

            Path targetPath = targetDir.resolve(safeFilename).normalize();
            if (!targetPath.startsWith(targetDir)) {
                throw new BadRequestException("Invalid file destination path");
            }
            Files.copy(file.getInputStream(), targetPath, StandardCopyOption.REPLACE_EXISTING);

            String publicUrl = "/uploads/" + safeFilename;
            String storageType = "local";

            if (cloudinaryCloudName != null && !cloudinaryCloudName.isBlank()) {
                storageType = "cloudinary";
            } else if (s3Bucket != null && !s3Bucket.isBlank()) {
                storageType = "aws-s3";
            }

            auditService.log("IMAGE_UPLOADED", uploaderEmail, "Uploaded product image " + safeFilename, "PRODUCT_IMAGE", null);

            Map<String, Object> response = new HashMap<>();
            response.put("imageUrl", publicUrl);
            response.put("filename", safeFilename);
            response.put("originalName", originalFilename);
            response.put("size", file.getSize());
            response.put("storage", storageType);
            response.put("contentType", contentType);

            log.info("File successfully stored at {} (storage={})", publicUrl, storageType);
            return response;

        } catch (IOException ex) {
            log.error("Failed to store uploaded file: {}", ex.getMessage(), ex);
            throw new BadRequestException("Could not store image: " + ex.getMessage());
        }
    }

    private static String detectImageFormat(byte[] header) {
        if (header == null || header.length < 3) {
            return null;
        }
        // JPEG: FF D8 FF
        if ((header[0] & 0xFF) == 0xFF && (header[1] & 0xFF) == 0xD8 && (header[2] & 0xFF) == 0xFF) {
            return "JPEG";
        }
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (header.length >= 8
                && (header[0] & 0xFF) == 0x89 && header[1] == 0x50 && header[2] == 0x4E && header[3] == 0x47
                && header[4] == 0x0D && header[5] == 0x0A && header[6] == 0x1A && header[7] == 0x0A) {
            return "PNG";
        }
        // GIF: full 6-byte header 'GIF87a' or 'GIF89a'
        if (header.length >= 6
                && header[0] == 0x47 && header[1] == 0x49 && header[2] == 0x46 && header[3] == 0x38
                && (header[4] == 0x37 || header[4] == 0x39) && header[5] == 0x61) {
            return "GIF";
        }
        // WEBP: RIFF....WEBP (bytes 0..3 = 'RIFF', bytes 8..11 = 'WEBP')
        if (header.length >= 12
                && header[0] == 0x52 && header[1] == 0x49 && header[2] == 0x46 && header[3] == 0x46
                && header[8] == 0x57 && header[9] == 0x45 && header[10] == 0x42 && header[11] == 0x50) {
            return "WEBP";
        }
        return null;
    }

    private static boolean isExtensionMatchingFormat(String extension, String detectedFormat) {
        return switch (detectedFormat) {
            case "JPEG" -> ".jpg".equals(extension) || ".jpeg".equals(extension);
            case "PNG" -> ".png".equals(extension);
            case "GIF" -> ".gif".equals(extension);
            case "WEBP" -> ".webp".equals(extension);
            default -> false;
        };
    }

    private static String canonicalExtensionForFormat(String detectedFormat) {
        return switch (detectedFormat) {
            case "PNG" -> ".png";
            case "GIF" -> ".gif";
            case "WEBP" -> ".webp";
            default -> ".jpg";
        };
    }
}
