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

        // Validate image magic bytes when octet-stream to prevent arbitrary binaries
        if ("application/octet-stream".equals(contentType)) {
            try {
                byte[] header = file.getInputStream().readNBytes(12);
                if (!isValidImageMagicBytes(header)) {
                    throw new BadRequestException("File content signature does not match a valid image format");
                }
            } catch (BadRequestException ex) {
                throw ex;
            } catch (Exception ex) {
                throw new BadRequestException("Could not verify file integrity: " + ex.getMessage());
            }
        }

        String originalFilename = file.getOriginalFilename();
        String extension = "";
        if (originalFilename != null && originalFilename.contains(".")) {
            extension = originalFilename.substring(originalFilename.lastIndexOf(".")).toLowerCase();
        } else {
            extension = ".jpg";
        }

        // Validate safe extension
        if (!extension.matches("^\\.(jpg|jpeg|png|webp|gif)$")) {
            throw new BadRequestException("Invalid image extension: " + extension + ". Allowed: .jpg, .jpeg, .png, .webp, .gif");
        }

        String safeFilename = UUID.randomUUID().toString() + extension;

        try {
            Path targetDir = Paths.get(uploadDir).toAbsolutePath().normalize();
            if (!Files.exists(targetDir)) {
                Files.createDirectories(targetDir);
            }

            Path targetPath = targetDir.resolve(safeFilename);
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

    private static boolean isValidImageMagicBytes(byte[] header) {
        if (header == null || header.length < 4) {
            return false;
        }
        // JPEG: FF D8 FF
        if ((header[0] & 0xFF) == 0xFF && (header[1] & 0xFF) == 0xD8 && (header[2] & 0xFF) == 0xFF) {
            return true;
        }
        // PNG: 89 50 4E 47
        if ((header[0] & 0xFF) == 0x89 && header[1] == 0x50 && header[2] == 0x4E && header[3] == 0x47) {
            return true;
        }
        // GIF: 47 49 46 38 ('GIF8')
        if (header[0] == 0x47 && header[1] == 0x49 && header[2] == 0x46 && header[3] == 0x38) {
            return true;
        }
        // WEBP: RIFF (first 4 bytes 52 49 46 46)
        if (header[0] == 0x52 && header[1] == 0x49 && header[2] == 0x46 && header[3] == 0x46) {
            return true;
        }
        return false;
    }
}
