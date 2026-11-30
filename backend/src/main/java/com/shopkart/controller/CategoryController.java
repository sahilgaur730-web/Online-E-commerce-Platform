package com.shopkart.controller;

import com.shopkart.common.ApiResponse;
import com.shopkart.dto.CategoryDto;
import com.shopkart.entity.Category;
import com.shopkart.service.CategoryService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.stream.Collectors;

/**
 * REST controller for catalog category exploration and navigation.
 * <p>
 * Provides public read access to top-level and hierarchical product categories.
 * </p>
 */
@RestController
@RequestMapping("/api/categories")
public class CategoryController {

    private final CategoryService categoryService;

    public CategoryController(CategoryService categoryService) {
        this.categoryService = categoryService;
    }

    /**
     * Retrieves all categories defined in the catalog system.
     *
     * @return response entity containing a list of all {@link CategoryDto} objects
     */
    @GetMapping
    public ResponseEntity<ApiResponse<List<CategoryDto>>> getAllCategories() {
        List<CategoryDto> dtos = categoryService.getAllCategories().stream()
                .map(CategoryDto::fromEntity)
                .collect(Collectors.toList());
        return ResponseEntity.ok(ApiResponse.ok(dtos));
    }

    /**
     * Retrieves root/top-level categories that do not have a parent category assigned.
     *
     * @return response entity containing a list of top-level {@link CategoryDto} objects
     */
    @GetMapping("/top")
    public ResponseEntity<ApiResponse<List<CategoryDto>>> getTopLevelCategories() {
        List<CategoryDto> dtos = categoryService.getTopLevelCategories().stream()
                .map(CategoryDto::fromEntity)
                .collect(Collectors.toList());
        return ResponseEntity.ok(ApiResponse.ok(dtos));
    }

    /**
     * Looks up a specific category by its unique URL slug.
     *
     * @param slug unique category slug string (e.g. "electronics", "fashion")
     * @return response entity containing matching {@link CategoryDto} object
     */
    @GetMapping("/{slug}")
    public ResponseEntity<ApiResponse<CategoryDto>> getCategoryBySlug(@PathVariable String slug) {
        Category category = categoryService.getCategoryBySlug(slug);
        return ResponseEntity.ok(ApiResponse.ok(CategoryDto.fromEntity(category)));
    }
}
