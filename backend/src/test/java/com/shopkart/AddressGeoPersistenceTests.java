package com.shopkart;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shopkart.model.Role;
import com.shopkart.entity.User;
import com.shopkart.repository.UserRepository;
import com.shopkart.security.JwtUtils;
import com.shopkart.security.UserPrincipal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public class AddressGeoPersistenceTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private JwtUtils jwtUtils;

    private String buyerToken;

    @BeforeEach
    void setUp() {
        User buyer = userRepository.save(new User(
                "Geo Test Buyer",
                "geo_buyer_" + System.nanoTime() + "@shopkart.com",
                "$2a$10$dummyHashedPasswordValueForGeoTest1234567890",
                Role.BUYER,
                "9876543210"
        ));
        buyerToken = jwtUtils.generateToken(UserPrincipal.create(buyer));
    }

    @Test
    @DisplayName("Backward-compatible POST/PUT without geo fields succeeds and defaults addressType to HOME")
    void testBackwardCompatibleAddressWithoutGeoFields() throws Exception {
        Map<String, Object> createPayload = new LinkedHashMap<>();
        createPayload.put("fullName", "Aarav Verma");
        createPayload.put("phone", "9876543210");
        createPayload.put("pincode", "201310");
        createPayload.put("streetAddress", "Plot 12, Knowledge Park III");
        createPayload.put("city", "Greater Noida");
        createPayload.put("state", "Uttar Pradesh");

        MvcResult createResult = mockMvc.perform(post("/api/addresses")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createPayload)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.addressType").value("HOME"))
                .andExpect(jsonPath("$.data.latitude").doesNotExist())
                .andExpect(jsonPath("$.data.longitude").doesNotExist())
                .andReturn();

        JsonNode created = objectMapper.readTree(createResult.getResponse().getContentAsString()).path("data");
        long addressId = created.path("id").asLong();

        Map<String, Object> updatePayload = new LinkedHashMap<>();
        updatePayload.put("fullName", "Aarav Verma");
        updatePayload.put("phone", "9876543210");
        updatePayload.put("pincode", "201310");
        updatePayload.put("streetAddress", "Plot 14, Knowledge Park III");
        updatePayload.put("city", "Greater Noida");
        updatePayload.put("state", "Uttar Pradesh");
        updatePayload.put("addressType", "");

        mockMvc.perform(put("/api/addresses/" + addressId)
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(updatePayload)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.addressType").value("HOME"))
                .andExpect(jsonPath("$.data.streetAddress").value("Plot 14, Knowledge Park III"));
    }

    @Test
    @DisplayName("Full persistence of latitude, longitude, landmark, and WORK/OTHER addressType")
    void testGeoCoordinatesAndMetadataPersistence() throws Exception {
        Map<String, Object> createPayload = new LinkedHashMap<>();
        createPayload.put("fullName", "Priya Nair");
        createPayload.put("phone", "8123456789");
        createPayload.put("pincode", "110001");
        createPayload.put("streetAddress", "Suite 204, Connaught Place");
        createPayload.put("city", "New Delhi");
        createPayload.put("state", "Delhi");
        createPayload.put("landmark", "Near Rajiv Chowk Gate 2");
        createPayload.put("addressType", "work");
        createPayload.put("latitude", 28.6328);
        createPayload.put("longitude", 77.2197);

        MvcResult createResult = mockMvc.perform(post("/api/addresses")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createPayload)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.addressType").value("WORK"))
                .andExpect(jsonPath("$.data.landmark").value("Near Rajiv Chowk Gate 2"))
                .andExpect(jsonPath("$.data.latitude").value(28.6328))
                .andExpect(jsonPath("$.data.longitude").value(77.2197))
                .andReturn();

        long addressId = objectMapper.readTree(createResult.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(get("/api/addresses")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].latitude").value(28.6328))
                .andExpect(jsonPath("$.data[0].longitude").value(77.2197))
                .andExpect(jsonPath("$.data[0].landmark").value("Near Rajiv Chowk Gate 2"));

        Map<String, Object> updatePayload = new LinkedHashMap<>();
        updatePayload.put("fullName", "Priya Nair");
        updatePayload.put("phone", "8123456789");
        updatePayload.put("pincode", "560103");
        updatePayload.put("streetAddress", "Flat 101, Bellandur");
        updatePayload.put("city", "Bengaluru");
        updatePayload.put("state", "Karnataka");
        updatePayload.put("landmark", "Opposite EcoWorld");
        updatePayload.put("addressType", "OTHER");
        updatePayload.put("latitude", 12.9279);
        updatePayload.put("longitude", 77.6762);

        mockMvc.perform(put("/api/addresses/" + addressId)
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(updatePayload)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.addressType").value("OTHER"))
                .andExpect(jsonPath("$.data.latitude").value(12.9279))
                .andExpect(jsonPath("$.data.longitude").value(77.6762));
    }

    @Test
    @DisplayName("Validation returns 400 on out-of-range coordinates, invalid PIN, invalid mobile, and invalid proxy PIN")
    void testAddressValidationErrors() throws Exception {
        Map<String, Object> invalidLat = new LinkedHashMap<>();
        invalidLat.put("fullName", "Test User");
        invalidLat.put("phone", "9876543210");
        invalidLat.put("pincode", "110001");
        invalidLat.put("streetAddress", "12 MG Road");
        invalidLat.put("city", "New Delhi");
        invalidLat.put("state", "Delhi");
        invalidLat.put("latitude", 120.0);
        invalidLat.put("longitude", 77.2);

        mockMvc.perform(post("/api/addresses")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(invalidLat)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.data.latitude").value("Latitude must be between -90 and 90"));

        Map<String, Object> invalidLng = new LinkedHashMap<>(invalidLat);
        invalidLng.put("latitude", 28.6);
        invalidLng.put("longitude", -190.5);

        mockMvc.perform(post("/api/addresses")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(invalidLng)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.data.longitude").value("Longitude must be between -180 and 180"));

        Map<String, Object> invalidPinAndPhone = new LinkedHashMap<>(invalidLat);
        invalidPinAndPhone.put("latitude", 28.6);
        invalidPinAndPhone.put("pincode", "000000");
        invalidPinAndPhone.put("phone", "1234567890");

        mockMvc.perform(post("/api/addresses")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(invalidPinAndPhone)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.data.pincode").value("Enter a valid 6-digit Indian PIN code"))
                .andExpect(jsonPath("$.data.phone").value("Enter a valid 10-digit Indian mobile number"));

        mockMvc.perform(get("/api/addresses/pincode/000000")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));
    }
}
