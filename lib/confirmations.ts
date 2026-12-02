import {
  createConfirmationTokenService,
  type ConfirmationTokenService,
} from "@/ai";

const globalConfirmations = globalThis as typeof globalThis & {
  __tripConfirmationService?: ConfirmationTokenService;
};

export function getConfirmationTokenService(): ConfirmationTokenService {
  if (!globalConfirmations.__tripConfirmationService) {
    globalConfirmations.__tripConfirmationService =
      createConfirmationTokenService({
        secret:
          process.env.CONFIRMATION_TOKEN_SECRET ??
          "local-development-confirmation-secret",
      });
  }

  return globalConfirmations.__tripConfirmationService;
}
