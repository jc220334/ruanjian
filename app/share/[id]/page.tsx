import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShareEditorialView } from "@/components/share/ShareEditorialView";
import { resolveEditorialTripServer } from "@/lib/editorial-trip-resolver";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const trip = await resolveEditorialTripServer(id);
  if (!trip) {
    return {
      title: "行程游记未找到 | 漫游志",
    };
  }
  return {
    title: `${trip.title} · ${trip.destination.name}行程志 | 漫游志`,
    description:
      trip.subtitle ??
      `${trip.destination.name} ${trip.days.length}日旅行路线、交互地图与贴士分享，支持一键复刻。`,
  };
}

export default async function ShareEditorialPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const trip = await resolveEditorialTripServer(id);

  if (!trip) {
    notFound();
  }

  return <ShareEditorialView trip={trip} />;
}
