import { beforeEach, describe, expect, it } from "vitest";

import {
  getEnabledAuthProviders,
  maskTarget,
  resetAuthMemoryForTests,
  sendVerificationCode,
  verifyOtpCodeOrThrow,
} from "@/lib/auth/account-service";
import {
  hashPassword,
  hashRecoveryCode,
  verifyPassword,
} from "@/lib/auth/token";
import { resetRedisFallbackForTests } from "@/lib/infra/redis";

describe("production multi-channel auth helpers", () => {
  beforeEach(() => {
    delete process.env.REDIS_URL;
    process.env.TRIP_DATA_MODE = "mock";
    process.env.SMS_PROVIDER = "mock";
    process.env.EMAIL_PROVIDER = "mock";
    resetRedisFallbackForTests();
    resetAuthMemoryForTests();
  });

  it("hashes and verifies passwords with scrypt + random salt", async () => {
    const h1 = await hashPassword("StrongPass!123");
    const h2 = await hashPassword("StrongPass!123");
    expect(h1).toMatch(/^scrypt:/);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword("StrongPass!123", h1)).toBe(true);
    expect(await verifyPassword("WrongPass", h1)).toBe(false);
  });

  it("uses peppered HMAC for recovery codes", () => {
    const h1 = hashRecoveryCode("AB12-CD34-EF56");
    const h2 = hashRecoveryCode("ab12 cd34 ef56");
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });

  it("masks phone and email contacts safely", () => {
    expect(maskTarget("sms", "13812345678")).toBe("138****5678");
    expect(maskTarget("email", "alice@example.com")).toBe("al***@example.com");
  });

  it("sends OTP, enforces 60s cooldown, and locks after 5 wrong attempts", async () => {
    const sent = await sendVerificationCode({
      channel: "sms",
      target: "13800138000",
      purpose: "login",
    });
    expect(sent.sent).toBe(true);
    expect(sent.devCode).toMatch(/^\d{6}$/);

    await expect(
      sendVerificationCode({
        channel: "sms",
        target: "13800138000",
        purpose: "login",
      }),
    ).rejects.toMatchObject({ status: 429 });

    for (let i = 0; i < 5; i += 1) {
      await expect(
        verifyOtpCodeOrThrow({
          channel: "sms",
          target: "13800138000",
          code: "000000",
          purpose: "login",
        }),
      ).rejects.toThrow();
    }

    await expect(
      verifyOtpCodeOrThrow({
        channel: "sms",
        target: "13800138000",
        code: sent.devCode!,
        purpose: "login",
      }),
    ).rejects.toMatchObject({ status: 429 });
  });

  it("lists enabled auth providers", () => {
    const providers = getEnabledAuthProviders();
    expect(providers.password).toBe(true);
    expect(providers.guest_upgrade).toBe(true);
  });
});
