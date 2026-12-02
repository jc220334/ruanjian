import {
  createConfirmationTokenService,
  type ConfirmationTokenService,
} from "@/ai";

const globalConfirmations = globalThis as typeof globalThis & {
  __tripConfirmationService?: ConfirmationTokenService;
};

export function getConfirmationTokenService(): ConfirmationTokenService {
  if (!globalConfirmations.__tripConfirmationService) {
    const providedSecret = process.env.CONFIRMATION_TOKEN_SECRET?.trim();
    const validSecret =
      providedSecret &&
      providedSecret.length >= 16 &&
      providedSecret !== "change-this-in-production"
        ? providedSecret
        : undefined;

    if (process.env.NODE_ENV === "production" && !validSecret) {
      throw new Error(
        "CONFIRMATION_TOKEN_SECRET must be set to at least 16 characters in production",
      );
    }

    globalConfirmations.__tripConfirmationService =
      createConfirmationTokenService({
        ...(validSecret ? { secret: validSecret } : {}),
      });
  }

  return globalConfirmations.__tripConfirmationService;
}
