package com.shopkart.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shopkart.common.ApiResponse;
import com.shopkart.dto.AddressDto;
import com.shopkart.exception.BadRequestException;
import com.shopkart.security.UserPrincipal;
import com.shopkart.service.AddressService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.regex.Pattern;

/**
 * REST controller managing buyer shipping and billing addresses.
 * <p>
 * Provides authenticated endpoints to list, create, modify, and delete delivery addresses.
 * All operations require an authenticated JWT and restrict access to the authenticated user's records.
 * </p>
 */
@RestController
@RequestMapping("/api/addresses")
public class AddressController {

    private static final Pattern INDIAN_PIN_PATTERN = Pattern.compile("^[1-9]\\d{5}$");

    private final AddressService addressService;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public AddressController(AddressService addressService) {
        this.addressService = addressService;
        this.objectMapper = new ObjectMapper();
        this.httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(4))
                .build();
    }

    /**
     * Retrieves all saved addresses for the authenticated user ordered by default status and recency.
     *
     * @param principal authenticated user principal injected via security context
     * @return response entity containing a list of {@link AddressDto}
     */
    @GetMapping
    public ResponseEntity<ApiResponse<List<AddressDto>>> getMyAddresses(@AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok(ApiResponse.ok(addressService.getAddressesByUser(principal.getId())));
    }

    /**
     * Creates a new shipping or billing address for the authenticated user.
     *
     * @param principal authenticated user principal
     * @param dto address data transfer object containing street, city, state, pincode, and type
     * @return response entity containing the created {@link AddressDto} with HTTP 200 OK
     */
    @PostMapping
    public ResponseEntity<ApiResponse<AddressDto>> addAddress(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody AddressDto dto) {
        AddressDto saved = addressService.addAddress(principal.getId(), dto);
        return ResponseEntity.ok(ApiResponse.ok("Address added successfully", saved));
    }

    /**
     * Updates an existing address owned by the authenticated user.
     *
     * @param id primary key ID of the address to update
     * @param principal authenticated user principal
     * @param dto updated address details
     * @return response entity containing the updated {@link AddressDto}
     */
    @PutMapping("/{id}")
    public ResponseEntity<ApiResponse<AddressDto>> updateAddress(
            @PathVariable Long id,
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody AddressDto dto) {
        AddressDto updated = addressService.updateAddress(principal.getId(), id, dto);
        return ResponseEntity.ok(ApiResponse.ok("Address updated successfully", updated));
    }

    /**
     * Deletes a specified address owned by the authenticated user.
     *
     * @param id primary key ID of the address to delete
     * @param principal authenticated user principal
     * @return response entity with a confirmation message and null data payload
     */
    @DeleteMapping("/{id}")
    public ResponseEntity<ApiResponse<Void>> deleteAddress(
            @PathVariable Long id,
            @AuthenticationPrincipal UserPrincipal principal) {
        addressService.deleteAddress(principal.getId(), id);
        return ResponseEntity.ok(ApiResponse.ok("Address deleted", null));
    }

    /**
     * Optional authenticated proxy endpoint for Indian PIN code postal lookup.
     *
     * @param pincode 6-digit Indian PIN code starting with 1-9
     * @return postal lookup payload from India Post API
     */
    @GetMapping("/pincode/{pincode}")
    public ResponseEntity<ApiResponse<JsonNode>> lookupPincode(@PathVariable String pincode) {
        String trimmed = pincode == null ? "" : pincode.trim();
        if (!INDIAN_PIN_PATTERN.matcher(trimmed).matches()) {
            throw new BadRequestException("Enter a valid 6-digit Indian PIN code");
        }
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create("https://api.postalpincode.in/pincode/" + trimmed))
                    .header("User-Agent", "ShopKart-Backend/1.0")
                    .header("Accept", "application/json")
                    .timeout(Duration.ofSeconds(5))
                    .GET()
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                        .body(ApiResponse.error("Postal lookup service unavailable"));
            }
            JsonNode root = objectMapper.readTree(response.body());
            return ResponseEntity.ok(ApiResponse.ok("PIN code lookup completed", root));
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(ApiResponse.error("Postal lookup service interrupted"));
        } catch (IOException ex) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(ApiResponse.error("Postal lookup service unavailable"));
        }
    }
}
