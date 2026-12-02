package com.shopkart.repository;

import com.shopkart.entity.Category;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface CategoryRepository extends JpaRepository<Category, Long> {

    @Override
    @EntityGraph(attributePaths = {"parent"})
    Optional<Category> findById(Long id);

    @EntityGraph(attributePaths = {"parent"})
    Optional<Category> findBySlug(String slug);

    @EntityGraph(attributePaths = {"parent"})
    List<Category> findByParentIsNullOrderByDisplayOrderAsc();

    @EntityGraph(attributePaths = {"parent"})
    List<Category> findAllByOrderByDisplayOrderAsc();
}
