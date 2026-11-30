export class ServiceError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(message: string, code: string, statusCode: number) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export class ValidationError extends ServiceError {
  readonly issues: ValidationIssue[];

  constructor(message: string, issues: ValidationIssue[] = []) {
    super(message, "VALIDATION_ERROR", 400);
    this.issues = issues;
  }
}

export class NotFoundError extends ServiceError {
  constructor(resource: string, identifier?: string) {
    super(
      identifier ? `${resource} (${identifier}) was not found.` : `${resource} was not found.`,
      "NOT_FOUND",
      404,
    );
  }
}

export class ForbiddenError extends ServiceError {
  constructor(message = "You do not have permission to perform this action.") {
    super(message, "FORBIDDEN", 403);
  }
}

export class ConflictError extends ServiceError {
  constructor(message: string) {
    super(message, "CONFLICT", 409);
  }
}

export class EmptyCartError extends ServiceError {
  constructor(message = "Cannot checkout with an empty cart.") {
    super(message, "EMPTY_CART", 400);
  }
}

export class InsufficientStockError extends ServiceError {
  readonly variantId: string;
  readonly requestedQuantity: number;
  readonly availableQuantity: number;

  constructor(
    variantId: string,
    requestedQuantity: number,
    availableQuantity: number,
    sku?: string,
  ) {
    const label = sku ? `SKU ${sku}` : `variant ${variantId}`;
    super(
      `Insufficient stock for ${label}: requested ${requestedQuantity}, available ${availableQuantity}.`,
      "INSUFFICIENT_STOCK",
      409,
    );
    this.variantId = variantId;
    this.requestedQuantity = requestedQuantity;
    this.availableQuantity = availableQuantity;
  }
}

export class InvalidCouponError extends ServiceError {
  readonly couponCode: string;
  readonly reason: string;

  constructor(couponCode: string, reason: string) {
    super(`Coupon "${couponCode}" is invalid: ${reason}`, "INVALID_COUPON", 400);
    this.couponCode = couponCode;
    this.reason = reason;
  }
}

export class InvalidOrderTransitionError extends ServiceError {
  readonly orderId: string;
  readonly fromStatus: string;
  readonly toStatus: string;

  constructor(orderId: string, fromStatus: string, toStatus: string) {
    super(
      `Cannot transition order ${orderId} from ${fromStatus} to ${toStatus}.`,
      "INVALID_ORDER_TRANSITION",
      409,
    );
    this.orderId = orderId;
    this.fromStatus = fromStatus;
    this.toStatus = toStatus;
  }
}
