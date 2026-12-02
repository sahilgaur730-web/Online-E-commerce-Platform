package com.shopkart.controller;

import com.shopkart.common.ApiResponse;
import com.shopkart.dto.CategoryDto;
import com.shopkart.service.CategoryService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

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
        return ResponseEntity.ok(ApiResponse.ok(categoryService.getAllCategories()));
    }

    /**
     * Retrieves root/top-level categories that do not have a parent category assigned.
     *
     * @return response entity containing a list of top-level {@link CategoryDto} objects
     */
    @GetMapping("/top")
    public ResponseEntity<ApiResponse<List<CategoryDto>>> getTopLevelCategories() {
        return ResponseEntity.ok(ApiResponse.ok(categoryService.getTopLevelCategories()));
    }

    /**
     * Looks up a specific category by its unique URL slug.
     *
     * @param slug unique category slug string (e.g. "electronics", "fashion")
     * @return response entity containing matching {@link CategoryDto} object
     */
    @GetMapping("/{slug}")
    public ResponseEntity<ApiResponse<CategoryDto>> getCategoryBySlug(@PathVariable String slug) {
        return ResponseEntity.ok(ApiResponse.ok(categoryService.getCategoryBySlug(slug)));
    }
}
