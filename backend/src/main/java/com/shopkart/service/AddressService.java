package com.shopkart.service;

import com.shopkart.exception.ResourceNotFoundException;
import com.shopkart.dto.AddressDto;
import com.shopkart.entity.Address;
import com.shopkart.entity.User;
import com.shopkart.repository.AddressRepository;
import com.shopkart.repository.UserRepository;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

/**
 * Business service managing customer shipping addresses, default-address switching,
 * and per-user ownership enforcement (BOLA protection).
 */
@Service
public class AddressService {

    private final AddressRepository addressRepository;
    private final UserRepository userRepository;

    public AddressService(AddressRepository addressRepository, UserRepository userRepository) {
        this.addressRepository = addressRepository;
        this.userRepository = userRepository;
    }

    @Transactional(readOnly = true)
    public List<AddressDto> getAddressesByUser(Long userId) {
        return addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(userId).stream()
                .map(this::toDto)
                .collect(Collectors.toList());
    }

    @Transactional
    public AddressDto addAddress(Long userId, AddressDto dto) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        List<Address> existing = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(userId);

        Address address = new Address();
        address.setUser(user);
        address.setFullName(dto.getFullName().trim());
        address.setPhone(dto.getPhone().trim());
        address.setPincode(dto.getPincode().trim());
        address.setStreetAddress(dto.getStreetAddress().trim());
        address.setCity(dto.getCity().trim());
        address.setState(dto.getState().trim());
        address.setLandmark(normalizeLandmark(dto.getLandmark()));
        address.setAddressType(normalizeAddressType(dto.getAddressType()));
        address.setLatitude(dto.getLatitude());
        address.setLongitude(dto.getLongitude());

        if (existing.isEmpty() || dto.isDefault()) {
            address.setDefault(true);
            if (dto.isDefault()) {
                existing.forEach(a -> {
                    a.setDefault(false);
                    addressRepository.save(a);
                });
            }
        }

        Address saved = addressRepository.save(address);
        return toDto(saved);
    }

    @Transactional
    public AddressDto updateAddress(Long userId, Long addressId, AddressDto dto) {
        Address address = addressRepository.findById(addressId)
                .orElseThrow(() -> new ResourceNotFoundException("Address not found"));
        if (!address.getUser().getId().equals(userId)) {
            throw new AccessDeniedException("Unauthorized access to address");
        }

        address.setFullName(dto.getFullName().trim());
        address.setPhone(dto.getPhone().trim());
        address.setPincode(dto.getPincode().trim());
        address.setStreetAddress(dto.getStreetAddress().trim());
        address.setCity(dto.getCity().trim());
        address.setState(dto.getState().trim());
        address.setLandmark(normalizeLandmark(dto.getLandmark()));
        address.setAddressType(normalizeAddressType(dto.getAddressType()));
        address.setLatitude(dto.getLatitude());
        address.setLongitude(dto.getLongitude());

        if (dto.isDefault() && !address.isDefault()) {
            List<Address> existing = addressRepository.findByUserIdOrderByIsDefaultDescCreatedAtDesc(userId);
            existing.forEach(a -> {
                a.setDefault(false);
                addressRepository.save(a);
            });
            address.setDefault(true);
        }

        Address saved = addressRepository.save(address);
        return toDto(saved);
    }

    @Transactional
    public void deleteAddress(Long userId, Long addressId) {
        Address address = addressRepository.findById(addressId)
                .orElseThrow(() -> new ResourceNotFoundException("Address not found"));
        if (!address.getUser().getId().equals(userId)) {
            throw new AccessDeniedException("Unauthorized access to address");
        }
        addressRepository.delete(address);
    }

    public AddressDto toDto(Address a) {
        AddressDto dto = new AddressDto();
        dto.setId(a.getId());
        dto.setFullName(a.getFullName());
        dto.setPhone(a.getPhone());
        dto.setPincode(a.getPincode());
        dto.setStreetAddress(a.getStreetAddress());
        dto.setCity(a.getCity());
        dto.setState(a.getState());
        dto.setLandmark(a.getLandmark());
        dto.setAddressType(normalizeAddressType(a.getAddressType()));
        dto.setLatitude(a.getLatitude());
        dto.setLongitude(a.getLongitude());
        dto.setDefault(a.isDefault());
        return dto;
    }

    private String normalizeAddressType(String addressType) {
        if (addressType == null || addressType.isBlank()) {
            return "HOME";
        }
        String normalized = addressType.trim().toUpperCase();
        if ("HOME".equals(normalized) || "WORK".equals(normalized) || "OTHER".equals(normalized)) {
            return normalized;
        }
        return "HOME";
    }

    private String normalizeLandmark(String landmark) {
        if (landmark == null || landmark.isBlank()) {
            return null;
        }
        return landmark.trim();
    }
}
