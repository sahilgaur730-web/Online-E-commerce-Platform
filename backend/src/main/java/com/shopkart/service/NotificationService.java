package com.shopkart.service;

import com.shopkart.dto.NotificationDto;
import com.shopkart.entity.Notification;
import com.shopkart.entity.User;
import com.shopkart.repository.NotificationRepository;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

/**
 * Business service managing user alert notifications, unread badge counts, and read-state transitions.
 */
@Service
public class NotificationService {

    private final NotificationRepository notificationRepository;

    public NotificationService(NotificationRepository notificationRepository) {
        this.notificationRepository = notificationRepository;
    }

    /**
     * Creates and persists a notification for the target user and returns its DTO representation.
     *
     * @param user recipient user entity
     * @param title notification headline
     * @param message notification body text
     * @param type notification category (e.g. {@code ORDER}, {@code SYSTEM})
     * @return persisted {@link NotificationDto}
     */
    @Transactional
    public NotificationDto notifyUser(User user, String title, String message, String type) {
        Notification notification = new Notification(user, title, message, type);
        Notification saved = notificationRepository.save(notification);
        return NotificationDto.fromEntity(saved);
    }

    /**
     * Retrieves all notifications for the given user ordered newest first.
     *
     * @param userId recipient user primary key ID
     * @return list of {@link NotificationDto}
     */
    @Transactional(readOnly = true)
    public List<NotificationDto> getUserNotifications(Long userId) {
        return notificationRepository.findByUserIdOrderByCreatedAtDesc(userId).stream()
                .map(NotificationDto::fromEntity)
                .collect(Collectors.toList());
    }

    /**
     * Counts unread notifications for the given user.
     *
     * @param userId recipient user primary key ID
     * @return count of unread notifications
     */
    @Transactional(readOnly = true)
    public long getUnreadCount(Long userId) {
        return notificationRepository.countByUserIdAndIsReadFalse(userId);
    }

    /**
     * Marks a single notification as read after verifying user ownership (BOLA guard).
     *
     * @param notificationId notification primary key ID
     * @param userId authenticated requesting user ID
     */
    @Transactional
    public void markAsRead(Long notificationId, Long userId) {
        notificationRepository.findById(notificationId).ifPresent(n -> {
            if (!n.getUser().getId().equals(userId)) {
                throw new AccessDeniedException("Unauthorized access to notification");
            }
            n.setRead(true);
            notificationRepository.save(n);
        });
    }

    /**
     * Marks all notifications belonging to the user as read.
     *
     * @param userId authenticated requesting user ID
     */
    @Transactional
    public void markAllAsRead(Long userId) {
        List<Notification> list = notificationRepository.findByUserIdOrderByCreatedAtDesc(userId);
        for (Notification n : list) {
            n.setRead(true);
        }
        notificationRepository.saveAll(list);
    }
}
