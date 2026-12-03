package com.shopkart;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shopkart.entity.User;
import com.shopkart.model.Role;
import com.shopkart.repository.UserRepository;
import com.shopkart.security.JwtUtils;
import com.shopkart.security.UserPrincipal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
public class AuthFlowHardeningTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private JwtUtils jwtUtils;

    @Test
    @DisplayName("Signup and login normalize email (.trim().toLowerCase()) and reject duplicate normalized email")
    void testEmailNormalizationAndDuplicateRejection() throws Exception {
        String suffix = String.valueOf(System.nanoTime());
        String rawEmail = "  Mixed.Case." + suffix + "@Gmail.COM  ";
        String normalizedEmail = "mixed.case." + suffix + "@gmail.com";

        String regBody = objectMapper.writeValueAsString(Map.of(
                "name", "  Gmail Buyer  ",
                "email", rawEmail,
                "password", "StrongPass@123",
                "phone", "9876543210",
                "role", "BUYER"
        ));

        MvcResult regRes = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(regBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.token").isNotEmpty())
                .andExpect(jsonPath("$.data.email").value(normalizedEmail))
                .andExpect(jsonPath("$.data.name").value("Gmail Buyer"))
                .andExpect(jsonPath("$.data.role").value("BUYER"))
                .andReturn();

        // Duplicate registration with lowercase/different whitespace must be rejected cleanly
        String dupBody = objectMapper.writeValueAsString(Map.of(
                "name", "Duplicate Buyer",
                "email", normalizedEmail,
                "password", "StrongPass@123"
        ));
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(dupBody))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));

        // Login with uppercase & whitespace email succeeds
        String loginBody = objectMapper.writeValueAsString(Map.of(
                "email", "  " + normalizedEmail.toUpperCase() + " ",
                "password", "StrongPass@123"
        ));
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.token").isNotEmpty())
                .andExpect(jsonPath("$.data.email").value(normalizedEmail));

        // Session hydration (/api/auth/me) works with the returned token
        String token = objectMapper.readTree(regRes.getResponse().getContentAsString())
                .path("data").path("token").asText();
        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.email").value(normalizedEmail))
                .andExpect(jsonPath("$.data.role").value("BUYER"));
    }

    @Test
    @DisplayName("Wrong password returns clean 401 'Invalid email or password' without 'session expired'")
    void testWrongPasswordReturnsClean401Message() throws Exception {
        String loginBody = objectMapper.writeValueAsString(Map.of(
                "email", "buyer@shopkart.com",
                "password", "DefinitelyWrongPassword999"
        ));

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.message").value("Invalid email or password"));
    }

    @Test
    @DisplayName("Stale or deactivated-user Authorization header does not block /api/auth/login or /api/auth/register")
    void testStaleOrDeactivatedTokenDoesNotBlockAuthRoutes() throws Exception {
        User deactivated = new User(
                "Deactivated Tester",
                "deactivated_auth_" + System.nanoTime() + "@gmail.com",
                "hashedplaceholder",
                Role.BUYER,
                "9876501122"
        );
        deactivated.setActive(false);
        deactivated = userRepository.saveAndFlush(deactivated);

        String deactivatedToken = jwtUtils.generateToken(UserPrincipal.create(deactivated));

        // 1. Stale/deactivated token must NOT block POST /api/auth/login
        String validLogin = objectMapper.writeValueAsString(Map.of(
                "email", "buyer@shopkart.com",
                "password", "buyer123"
        ));
        mockMvc.perform(post("/api/auth/login")
                        .header("Authorization", "Bearer " + deactivatedToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validLogin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.token").isNotEmpty());

        // 2. Stale/deactivated token must NOT block POST /api/auth/register
        String freshEmail = "fresh_stale_" + System.nanoTime() + "@gmail.com";
        String validReg = objectMapper.writeValueAsString(Map.of(
                "name", "Fresh User",
                "email", freshEmail,
                "password", "Strong@123"
        ));
        mockMvc.perform(post("/api/auth/register")
                        .header("Authorization", "Bearer " + deactivatedToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validReg))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.email").value(freshEmail));
    }

    @Test
    @DisplayName("CORS preflight OPTIONS request on /api/auth/login is permitted")
    void testCorsPreflightOptionsPermitted() throws Exception {
        mockMvc.perform(options("/api/auth/login")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "Content-Type,Authorization"))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("Oversized registration fields return 400 validation JSON instead of 500")
    void testOversizedRegistrationFieldsReturn400ValidationError() throws Exception {
        String longPhoneBody = objectMapper.writeValueAsString(Map.of(
                "name", "Oversized Phone Buyer",
                "email", "oversized_phone_" + System.nanoTime() + "@gmail.com",
                "password", "StrongPass@123",
                "phone", "1234567890123456789012345"
        ));

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(longPhoneBody))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.message").value("Validation failed"))
                .andExpect(jsonPath("$.data.phone").isNotEmpty());

        String longName = "A".repeat(260);
        String longNameBody = objectMapper.writeValueAsString(Map.of(
                "name", longName,
                "email", "oversized_name_" + System.nanoTime() + "@gmail.com",
                "password", "StrongPass@123"
        ));

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(longNameBody))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.message").value("Validation failed"))
                .andExpect(jsonPath("$.data.name").isNotEmpty());
    }
}
