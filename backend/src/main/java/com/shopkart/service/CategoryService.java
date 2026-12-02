package com.shopkart.service;

import com.shopkart.dto.CategoryDto;
import com.shopkart.entity.Category;
import com.shopkart.exception.ResourceNotFoundException;
import com.shopkart.repository.CategoryRepository;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

/**
 * Read-only catalog service exposing product categories as cached {@link CategoryDto} projections.
 */
@Service
@Transactional(readOnly = true)
public class CategoryService {

    private final CategoryRepository categoryRepository;

    public CategoryService(CategoryRepository categoryRepository) {
        this.categoryRepository = categoryRepository;
    }

    /**
     * Retrieves all root categories that have no parent category, ordered by display order.
     *
     * @return list of top-level {@link CategoryDto} items
     */
    @Cacheable(value = "categories", key = "'topLevel'", unless = "#result == null || #result.isEmpty()")
    public List<CategoryDto> getTopLevelCategories() {
        return categoryRepository.findByParentIsNullOrderByDisplayOrderAsc().stream()
                .map(CategoryDto::fromEntity)
                .collect(Collectors.toList());
    }

    /**
     * Retrieves all categories in the catalog ordered by display order.
     *
     * @return list of {@link CategoryDto} items
     */
    @Cacheable(value = "categories", key = "'all'", unless = "#result == null || #result.isEmpty()")
    public List<CategoryDto> getAllCategories() {
        return categoryRepository.findAllByOrderByDisplayOrderAsc().stream()
                .map(CategoryDto::fromEntity)
                .collect(Collectors.toList());
    }

    /**
     * Finds a single category by its unique URL slug.
     *
     * @param slug category slug
     * @return matching {@link CategoryDto}
     * @throws ResourceNotFoundException if no category matches the slug
     */
    public CategoryDto getCategoryBySlug(String slug) {
        Category category = categoryRepository.findBySlug(slug)
                .orElseThrow(() -> new ResourceNotFoundException("Category not found with slug: " + slug));
        return CategoryDto.fromEntity(category);
    }

    /**
     * Finds a single category by its primary key ID.
     *
     * @param id category primary key ID
     * @return matching {@link CategoryDto}
     * @throws ResourceNotFoundException if no category matches the ID
     */
    public CategoryDto getCategoryById(Long id) {
        Category category = categoryRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Category not found with id: " + id));
        return CategoryDto.fromEntity(category);
    }
}
