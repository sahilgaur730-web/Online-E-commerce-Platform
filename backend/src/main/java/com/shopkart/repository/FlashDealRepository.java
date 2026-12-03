package com.shopkart.repository;

import com.shopkart.entity.FlashDeal;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public interface FlashDealRepository extends JpaRepository<FlashDeal, Long> {

    @Override
    @EntityGraph(attributePaths = {"product", "product.category", "product.images"})
    Optional<FlashDeal> findById(Long id);

    @EntityGraph(attributePaths = {"product", "product.category", "product.images"})
    @Query("SELECT fd FROM FlashDeal fd WHERE fd.active = true AND fd.startTime <= :now AND fd.endTime > :now ORDER BY fd.endTime ASC")
    List<FlashDeal> findActiveDeals(@Param("now") Instant now);

    @EntityGraph(attributePaths = {"product"})
    @Query("SELECT fd FROM FlashDeal fd WHERE fd.product.id = :productId "
            + "AND fd.startTime <= :now AND fd.endTime > :now "
            + "AND (fd.active = true OR fd.soldCount >= fd.stockLimit)")
    List<FlashDeal> findActiveOrExhaustedDealsForProduct(@Param("productId") Long productId, @Param("now") Instant now);

    @EntityGraph(attributePaths = {"product", "product.category", "product.images"})
    List<FlashDeal> findAllByOrderByCreatedAtDesc();

    List<FlashDeal> findByProductId(Long productId);

    boolean existsByProductIdAndActiveTrueAndEndTimeAfter(Long productId, Instant now);

    @Modifying
    @Transactional
    @Query("DELETE FROM FlashDeal fd WHERE fd.product.id = :productId")
    void deleteByProductId(@Param("productId") Long productId);
}
