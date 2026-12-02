package com.shopkart.dto;

import com.shopkart.entity.Category;
import org.hibernate.Hibernate;
import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

/**
 * Data transfer object representing a product category in public and admin API responses.
 */
public class CategoryDto implements Serializable {

    private static final long serialVersionUID = 1L;

    private Long id;
    private String name;
    private String slug;
    private String description;
    private String iconName;
    private String imageUrl;
    private int displayOrder;
    private Long parentId;
    private List<CategoryDto> subCategories = new ArrayList<>();

    public CategoryDto() {
    }

    public CategoryDto(Long id, String name, String slug, String description, String iconName, String imageUrl, int displayOrder, Long parentId) {
        this.id = id;
        this.name = name;
        this.slug = slug;
        this.description = description;
        this.iconName = iconName;
        this.imageUrl = imageUrl;
        this.displayOrder = displayOrder;
        this.parentId = parentId;
    }

    public static CategoryDto fromEntity(Category category) {
        if (category == null) {
            return null;
        }
        CategoryDto dto = new CategoryDto(
                category.getId(),
                category.getName(),
                category.getSlug(),
                category.getDescription(),
                category.getIconName(),
                category.getImageUrl(),
                category.getDisplayOrder(),
                category.getParent() != null ? category.getParent().getId() : null
        );
        if (category.getSubCategories() != null && Hibernate.isInitialized(category.getSubCategories()) && !category.getSubCategories().isEmpty()) {
            dto.setSubCategories(
                    category.getSubCategories().stream()
                            .map(CategoryDto::fromEntity)
                            .collect(Collectors.toList())
            );
        }
        return dto;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getSlug() {
        return slug;
    }

    public void setSlug(String slug) {
        this.slug = slug;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public String getIconName() {
        return iconName;
    }

    public void setIconName(String iconName) {
        this.iconName = iconName;
    }

    public String getImageUrl() {
        return imageUrl;
    }

    public void setImageUrl(String imageUrl) {
        this.imageUrl = imageUrl;
    }

    public int getDisplayOrder() {
        return displayOrder;
    }

    public void setDisplayOrder(int displayOrder) {
        this.displayOrder = displayOrder;
    }

    public Long getParentId() {
        return parentId;
    }

    public void setParentId(Long parentId) {
        this.parentId = parentId;
    }

    public List<CategoryDto> getSubCategories() {
        return subCategories;
    }

    public void setSubCategories(List<CategoryDto> subCategories) {
        this.subCategories = subCategories;
    }
}
