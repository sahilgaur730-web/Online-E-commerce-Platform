package com.shopkart;

import com.shopkart.dto.AddToCartRequest;
import com.shopkart.dto.CreateOrderRequest;
import com.shopkart.dto.OrderDto;
import com.shopkart.dto.PaymentIntentRequest;
import com.shopkart.entity.Address;
import com.shopkart.entity.Category;
import com.shopkart.entity.Product;
import com.shopkart.entity.User;
import com.shopkart.exception.BadRequestException;
import com.shopkart.repository.AddressRepository;
import com.shopkart.repository.CategoryRepository;
import com.shopkart.repository.ProductRepository;
import com.shopkart.repository.UserRepository;
import com.shopkart.service.CartService;
import com.shopkart.service.OrderService;
import com.shopkart.service.PaymentService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

@SpringBootTest
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "shopkart.pricing.tax-rate=0.10",
        "shopkart.pricing.tax-inclusive=false",
        "payment.mock-enabled=false"
})
public class CustomTaxAndStrictGatewayTests {

    @Autowired
    private OrderService orderService;

    @Autowired
    private PaymentService paymentService;

    @Autowired
    private CartService cartService;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private AddressRepository addressRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired
    private ProductRepository productRepository;

    @Test
    @DisplayName("1. Configurable tax rate (10% exclusive) updates OrderService.calculateOrderPricing and finalAmount")
    void testConfigurableTaxRateCalculation() {
        User b = userRepository.findByEmail("buyer@shopkart.com").orElseThrow();
        User s = userRepository.findByEmail("seller@shopkart.com").orElseThrow();
        Address addr = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(b.getId()).get(0);
        Category cat = categoryRepository.findAll().get(0);

        Product p = new Product();
        p.setTitle("Exclusive Tax Item " + System.currentTimeMillis());
        p.setDescription("Tax config test");
        p.setBrand("ShopKart");
        p.setPrice(new BigDecimal("1000.00"));
        p.setOriginalPrice(new BigDecimal("1000.00"));
        p.setStock(10);
        p.setCategory(cat);
        p.setSeller(s);
        p = productRepository.saveAndFlush(p);

        cartService.clearCart(b.getId());
        cartService.addToCart(b.getId(), new AddToCartRequest(p.getId(), 1));

        OrderDto order = orderService.createOrder(b.getId(), new CreateOrderRequest(addr.getId(), "UPI"));
        assertEquals(0, new BigDecimal("100.00").compareTo(order.getTaxAmount()),
                "10% exclusive tax on ₹1000 must equal ₹100.00");
        assertEquals(0, new BigDecimal("1100.00").compareTo(order.getFinalAmount()),
                "Final total with 10% exclusive tax on ₹1000 must equal ₹1100.00");
    }

    @Test
    @DisplayName("2. Mock mode disabled when payment.mock-enabled=false prevents silent gateway order fallback")
    void testMockModeDisabledPreventsFallback() {
        assertFalse(paymentService.isMockMode(), "Mock mode must be disabled when payment.mock-enabled=false");
        User b = userRepository.findByEmail("buyer@shopkart.com").orElseThrow();
        User s = userRepository.findByEmail("seller@shopkart.com").orElseThrow();
        Address addr = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(b.getId()).get(0);
        Category cat = categoryRepository.findAll().get(0);

        Product p = new Product();
        p.setTitle("Strict Gateway Item " + System.currentTimeMillis());
        p.setDescription("Strict gateway test");
        p.setBrand("ShopKart");
        p.setPrice(new BigDecimal("600.00"));
        p.setOriginalPrice(new BigDecimal("600.00"));
        p.setStock(5);
        p.setCategory(cat);
        p.setSeller(s);
        p = productRepository.saveAndFlush(p);

        cartService.clearCart(b.getId());
        cartService.addToCart(b.getId(), new AddToCartRequest(p.getId(), 1));
        OrderDto order = orderService.createOrder(b.getId(), new CreateOrderRequest(addr.getId(), "CARD"));

        assertThrows(BadRequestException.class, () ->
                        paymentService.createPaymentIntent(b.getId(), new PaymentIntentRequest(order.getId())),
                "With mock-enabled=false and invalid/offline Razorpay credentials, createPaymentIntent must fail cleanly");
    }

    @Test
    @DisplayName("3. calculateOrderPricing handles empty/null cart items without adding delivery fee")
    void testCalculateOrderPricingEmptyBoundary() {
        OrderService.OrderPricing emptyPricing = orderService.calculateOrderPricing(java.util.Collections.emptyList());
        assertEquals(0, BigDecimal.ZERO.compareTo(emptyPricing.deliveryFee));
        assertEquals(0, BigDecimal.ZERO.compareTo(emptyPricing.taxAmount));
        assertEquals(0, BigDecimal.ZERO.compareTo(emptyPricing.finalTotal));

        OrderService.OrderPricing nullPricing = orderService.calculateOrderPricing(null);
        assertEquals(0, BigDecimal.ZERO.compareTo(nullPricing.deliveryFee));
        assertEquals(0, BigDecimal.ZERO.compareTo(nullPricing.finalTotal));
    }
}
