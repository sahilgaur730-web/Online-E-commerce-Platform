package com.shopkart.service;

import com.shopkart.dto.ProductDto;
import com.shopkart.entity.Product;
import com.shopkart.entity.ProductImage;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * Component responsible for mapping {@link Product} JPA entities to {@link ProductDto} payloads
 * within active transactional boundaries.
 */
@Component
public class ProductMapper {

    private static final String DEFAULT_IMAGE_URL =
            "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&q=80";

    /**
     * Maps a {@link Product} entity to a {@link ProductDto} using the product's initialized image list.
     *
     * @param p product entity
     * @return mapped {@link ProductDto}, or {@code null} if {@code p} is {@code null}
     */
    public ProductDto toDto(Product p) {
        if (p == null) {
            return null;
        }
        return toDto(p, p.getImages());
    }

    /**
     * Maps a {@link Product} entity to a {@link ProductDto} using a pre-fetched image collection
     * to avoid N+1 lazy loading during paginated catalog queries.
     *
     * @param p product entity
     * @param images pre-fetched or initialized list of {@link ProductImage} entities
     * @return mapped {@link ProductDto}
     */
    public ProductDto toDto(Product p, List<ProductImage> images) {
        if (p == null) {
            return null;
        }
        ProductDto dto = new ProductDto();
        dto.setId(p.getId());
        dto.setTitle(p.getTitle());
        dto.setDescription(p.getDescription());
        dto.setBrand(p.getBrand());
        dto.setPrice(p.getPrice());
        dto.setOriginalPrice(p.getOriginalPrice());
        dto.setDiscountPercentage(p.getDiscountPercentage());
        dto.setSku(p.getSku());
        dto.setStock(p.getStock());
        dto.setInStock(p.getStock() > 0);
        dto.setRating(p.getRating());
        dto.setRatingCount(p.getRatingCount());
        dto.setReviewCount(p.getReviewCount());

        if (p.getCategory() != null) {
            dto.setCategoryId(p.getCategory().getId());
            dto.setCategoryName(p.getCategory().getName());
            dto.setCategorySlug(p.getCategory().getSlug());
        }

        if (p.getSeller() != null) {
            dto.setSellerId(p.getSeller().getId());
            dto.setSellerName(p.getSeller().getStoreName() != null
                    ? p.getSeller().getStoreName()
                    : p.getSeller().getName());
        }

        List<String> urls = new ArrayList<>();
        String primary = null;
        if (images != null && !images.isEmpty()) {
            for (ProductImage img : images) {
                urls.add(img.getImageUrl());
                if (img.isPrimary() || primary == null) {
                    primary = img.getImageUrl();
                }
            }
        }
        dto.setImageUrls(urls);
        dto.setPrimaryImage(primary != null ? primary : DEFAULT_IMAGE_URL);

        dto.setSpecifications(p.getSpecifications());
        dto.setFeatured(p.isFeatured());
        dto.setDealOfTheDay(p.isDealOfTheDay());
        dto.setTopOffer(p.isTopOffer());

        return dto;
    }
}
