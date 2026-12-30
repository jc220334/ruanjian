import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { logger } from "@/lib/infra/logger";
import { redisCacheGetJson, redisCacheSetJson } from "@/lib/infra/redis";
import { isDemoTrip } from "@/lib/mock-services/store";
import type { RideOrder, RideQuote } from "@/ai";

const QUOTE_TTL_SECONDS = 300;

export async function persistRideQuote(
  quote: RideQuote,
  options?: { tripId?: string; bookingUrl?: string },
): Promise<void> {
  if (!quote.quoteId) return;
  const expiresAt = quote.quoteExpiresAt
    ? new Date(quote.quoteExpiresAt)
    : new Date(Date.now() + QUOTE_TTL_SECONDS * 1000);

  await redisCacheSetJson(
    `ride:quote:${quote.quoteId}`,
    { quote, bookingUrl: options?.bookingUrl ?? null },
    QUOTE_TTL_SECONDS,
    "ride-quote",
  );

  if (isDatabaseMode()) {
    const safeTripId =
      options?.tripId && !isDemoTrip(options.tripId) ? options.tripId : null;
    try {
      await prisma.rideQuoteRecord.upsert({
        where: { id: quote.quoteId },
        create: {
          id: quote.quoteId,
          tripId: safeTripId,
          provider: quote.provider,
          payloadJson: JSON.stringify(quote),
          bookingUrl: options?.bookingUrl ?? null,
          expiresAt,
        },
        update: {
          payloadJson: JSON.stringify(quote),
          bookingUrl: options?.bookingUrl ?? null,
          expiresAt,
        },
      });
    } catch (err) {
      logger.warn({ err, quoteId: quote.quoteId }, "Failed to persist ride quote to DB");
    }
  }
}

export async function loadPersistedRideQuote(
  quoteId: string,
): Promise<{ quote: RideQuote; bookingUrl: string | null } | null> {
  const cached = await redisCacheGetJson<{ quote: RideQuote; bookingUrl: string | null }>(
    `ride:quote:${quoteId}`,
    "ride-quote",
  );
  if (cached) return cached;

  if (!isDatabaseMode()) return null;
  const row = await prisma.rideQuoteRecord.findUnique({ where: { id: quoteId } });
  if (!row || row.expiresAt.getTime() <= Date.now()) return null;
  try {
    return {
      quote: JSON.parse(row.payloadJson) as RideQuote,
      bookingUrl: row.bookingUrl,
    };
  } catch {
    return null;
  }
}

export async function persistRideOrder(
  order: RideOrder,
  tripId: string,
): Promise<void> {
  if (!isDatabaseMode() || isDemoTrip(tripId)) return;
  try {
    await prisma.rideOrderRecord.upsert({
      where: { id: order.orderId },
      create: {
        id: order.orderId,
        tripId,
        quoteId: order.quoteId,
        provider: order.provider,
        status: order.status,
        payloadJson: JSON.stringify(order),
      },
      update: {
        status: order.status,
        payloadJson: JSON.stringify(order),
      },
    });
  } catch (err) {
    logger.warn(
      { err, orderId: order.orderId, tripId },
      "Failed to persist ride order to DB",
    );
  }
}

export async function loadPersistedRideOrder(
  orderId: string,
): Promise<RideOrder | null> {
  if (!isDatabaseMode()) return null;
  const row = await prisma.rideOrderRecord.findUnique({ where: { id: orderId } });
  if (!row) return null;
  try {
    return JSON.parse(row.payloadJson) as RideOrder;
  } catch {
    return null;
  }
}
