package com.shopkart.service;

import com.shopkart.dto.SalesReportDTO;
import com.shopkart.repository.jdbc.SalesAnalyticsJdbcDao;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Service layer facade over {@link SalesAnalyticsJdbcDao} enforcing strict controller-to-service
 * layering boundaries for administrative sales analytics queries.
 */
@Service
@Transactional(readOnly = true)
public class AnalyticsService {

    private final SalesAnalyticsJdbcDao salesAnalyticsJdbcDao;

    public AnalyticsService(SalesAnalyticsJdbcDao salesAnalyticsJdbcDao) {
        this.salesAnalyticsJdbcDao = salesAnalyticsJdbcDao;
    }

    /**
     * Generates a platform sales analytics report using the default top-product limit.
     *
     * @return {@link SalesReportDTO} containing overall metrics, category breakdown, and top products
     */
    public SalesReportDTO generateSalesReport() {
        return salesAnalyticsJdbcDao.generateSalesReport();
    }

    /**
     * Generates a platform sales analytics report capped to {@code topLimit} top-selling products.
     *
     * @param topLimit maximum number of top-selling products to include
     * @return {@link SalesReportDTO} containing overall metrics, category breakdown, and top products
     */
    public SalesReportDTO generateSalesReport(int topLimit) {
        return salesAnalyticsJdbcDao.generateSalesReport(topLimit);
    }
}
