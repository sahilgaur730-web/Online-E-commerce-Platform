package com.shopkart.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shopkart.common.ApiResponse;
import com.shopkart.config.properties.RateLimitProperties;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.lang.NonNull;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * In-memory sliding-window rate limiter protecting public authentication and
 * payment webhook endpoints against brute-force and flooding attacks.
 */
@Component
public class RateLimitingFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(RateLimitingFilter.class);
    private static final int MAX_TRACKED_KEYS = 10_000;

    private final RateLimitProperties properties;
    private final ObjectMapper objectMapper;
    private final Map<String, Deque<Long>> requestBuckets = new LinkedHashMap<>(256, 0.75f, true);

    public RateLimitingFilter(RateLimitProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    @Override
    protected void doFilterInternal(
            @NonNull HttpServletRequest request,
            @NonNull HttpServletResponse response,
            @NonNull FilterChain filterChain) throws ServletException, IOException {

        if (properties == null || !properties.isEnabled() || !HttpMethod.POST.matches(request.getMethod())) {
            filterChain.doFilter(request, response);
            return;
        }

        String path = resolveRequestPath(request);
        String bucket = resolveBucket(path);
        if (bucket == null) {
            filterChain.doFilter(request, response);
            return;
        }

        int maxRequests = "webhook".equals(bucket)
                ? properties.getWebhookMaxRequests()
                : properties.getAuthMaxRequests();
        int windowSeconds = Math.max(1, properties.getWindowSeconds());
        long windowMillis = windowSeconds * 1000L;

        if (maxRequests <= 0) {
            filterChain.doFilter(request, response);
            return;
        }

        String clientKey = resolveClientIp(request) + "|" + bucket;
        long now = System.currentTimeMillis();

        Deque<Long> timestamps;
        synchronized (requestBuckets) {
            timestamps = requestBuckets.get(clientKey);
            if (timestamps == null) {
                if (requestBuckets.size() >= MAX_TRACKED_KEYS) {
                    evictBeforeInsert(now - windowMillis);
                }
                timestamps = new ArrayDeque<>();
                requestBuckets.put(clientKey, timestamps);
            }
        }

        boolean allowed;
        synchronized (timestamps) {
            long cutoff = now - windowMillis;
            while (!timestamps.isEmpty() && timestamps.peekFirst() <= cutoff) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= maxRequests) {
                allowed = false;
            } else {
                timestamps.addLast(now);
                allowed = true;
            }
        }

        if (!allowed) {
            log.warn("Rate limit exceeded for bucket={} clientIp={}", bucket, resolveClientIp(request));
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setHeader("Retry-After", String.valueOf(windowSeconds));
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            ApiResponse<Void> body = ApiResponse.error("Too many requests. Please try again later.");
            response.getWriter().write(objectMapper.writeValueAsString(body));
            return;
        }

        filterChain.doFilter(request, response);
    }

    /**
     * Clears all tracked sliding-window buckets (useful in test isolation).
     */
    public void clearBuckets() {
        synchronized (requestBuckets) {
            requestBuckets.clear();
        }
    }

    private static String resolveRequestPath(HttpServletRequest request) {
        String servletPath = request.getServletPath();
        if (servletPath != null && !servletPath.isEmpty()) {
            return servletPath;
        }
        return request.getRequestURI();
    }

    private static String resolveBucket(String path) {
        if ("/api/auth/login".equals(path)) {
            return "auth-login";
        }
        if ("/api/auth/register".equals(path)) {
            return "auth-register";
        }
        if ("/api/payments/webhook".equals(path)) {
            return "webhook";
        }
        return null;
    }

    private static String resolveClientIp(HttpServletRequest request) {
        String remoteAddr = request.getRemoteAddr();
        return (remoteAddr != null && !remoteAddr.isBlank()) ? remoteAddr : "unknown";
    }

    private void evictBeforeInsert(long cutoff) {
        Iterator<Map.Entry<String, Deque<Long>>> iterator = requestBuckets.entrySet().iterator();
        while (iterator.hasNext() && requestBuckets.size() >= MAX_TRACKED_KEYS) {
            Map.Entry<String, Deque<Long>> eldest = iterator.next();
            Deque<Long> deque = eldest.getValue();
            boolean expired;
            synchronized (deque) {
                expired = deque.isEmpty() || deque.peekLast() <= cutoff;
            }
            iterator.remove();
            if (!expired && requestBuckets.size() < MAX_TRACKED_KEYS) {
                break;
            }
        }
    }
}
