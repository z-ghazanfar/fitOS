import { IntegrationProvider, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const sharedGptDefaultUrl = "https://chatgpt.com/g/g-6a2a5141df748191bfd6b758d17fdcba-fitos-coach";
export const sharedGptUrlSettingKey = "shared_gpt_url";
export const sharedGptClientIdSettingKey = "shared_gpt_oauth_client_id";

export type OnboardingUseCase = "nutrition" | "training" | "recovery" | "coach";
export type OnboardingWearableSource = "none" | "whoop" | "oura" | "garmin";
export type OnboardingTrainingSource = "none" | "manual" | "hevy";

const useCases = new Set<OnboardingUseCase>(["nutrition", "training", "recovery", "coach"]);
const wearableSources = new Set<OnboardingWearableSource>(["none", "whoop", "oura", "garmin"]);
const trainingSources = new Set<OnboardingTrainingSource>(["none", "manual", "hevy"]);

export function normalizeUseCases(values: unknown): OnboardingUseCase[] {
  const raw = Array.isArray(values) ? values : [];
  const selected = raw.filter((value): value is OnboardingUseCase => typeof value === "string" && useCases.has(value as OnboardingUseCase));
  return selected.length ? Array.from(new Set(selected)) : ["nutrition", "coach"];
}

export function normalizeWearableSource(value: unknown): OnboardingWearableSource {
  return typeof value === "string" && wearableSources.has(value as OnboardingWearableSource) ? (value as OnboardingWearableSource) : "none";
}

export function normalizeTrainingSource(value: unknown): OnboardingTrainingSource {
  return typeof value === "string" && trainingSources.has(value as OnboardingTrainingSource) ? (value as OnboardingTrainingSource) : "none";
}

export function modulesFromOnboarding(input: {
  useCases: OnboardingUseCase[];
  wearableSource: OnboardingWearableSource;
  trainingSource: OnboardingTrainingSource;
  completed?: boolean;
}) {
  const moduleSet = new Set<string>();
  for (const useCase of input.useCases) {
    moduleSet.add(useCase);
  }

  if (input.trainingSource === "hevy") {
    moduleSet.add("training");
    moduleSet.add("hevy");
  } else if (input.trainingSource === "manual") {
    moduleSet.add("training");
    moduleSet.add("manual_training");
  }

  if (input.wearableSource === "whoop" || input.wearableSource === "oura" || input.wearableSource === "garmin") {
    moduleSet.add("recovery");
    moduleSet.add(input.wearableSource);
  }

  if (input.completed) {
    moduleSet.add("onboarding_complete");
  }

  return Array.from(moduleSet).sort();
}

export function onboardingSelectionsFromModules(modules: string[]) {
  const moduleSet = new Set(modules);
  const useCases: OnboardingUseCase[] = [];
  if (moduleSet.has("nutrition")) useCases.push("nutrition");
  if (moduleSet.has("training") || moduleSet.has("hevy") || moduleSet.has("manual_training")) useCases.push("training");
  if (moduleSet.has("recovery") || moduleSet.has("whoop") || moduleSet.has("oura") || moduleSet.has("garmin")) useCases.push("recovery");
  if (moduleSet.has("coach")) useCases.push("coach");

  const wearableSource: OnboardingWearableSource = moduleSet.has("whoop")
    ? "whoop"
    : moduleSet.has("oura")
      ? "oura"
      : moduleSet.has("garmin")
        ? "garmin"
        : "none";

  const trainingSource: OnboardingTrainingSource = moduleSet.has("hevy") ? "hevy" : moduleSet.has("manual_training") ? "manual" : "none";

  return {
    useCases: useCases.length ? useCases : (["nutrition", "coach"] as OnboardingUseCase[]),
    wearableSource,
    trainingSource,
  };
}

function isMissingTable(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

export async function getSharedGptConfig() {
  let sharedGptUrl = process.env.SHARED_GPT_URL || sharedGptDefaultUrl;
  let sharedGptClientId = process.env.SHARED_GPT_CLIENT_ID || "";

  try {
    const settings = await prisma.appSetting.findMany({
      where: { key: { in: [sharedGptUrlSettingKey, sharedGptClientIdSettingKey] } },
    });
    for (const setting of settings) {
      if (setting.key === sharedGptUrlSettingKey && setting.value.trim()) {
        sharedGptUrl = setting.value.trim();
      }
      if (setting.key === sharedGptClientIdSettingKey && setting.value.trim()) {
        sharedGptClientId = setting.value.trim();
      }
    }
  } catch (error) {
    if (!isMissingTable(error)) throw error;
  }

  if (!sharedGptClientId) {
    const client = await prisma.oAuthClient.findFirst({
      where: { revokedAt: null },
      orderBy: { createdAt: "desc" },
    });
    sharedGptClientId = client?.clientId ?? "";
  }

  return { sharedGptUrl, sharedGptClientId };
}

export async function saveSharedGptConfig(input: { sharedGptUrl: string; sharedGptClientId: string }) {
  const sharedGptUrl = input.sharedGptUrl.trim() || sharedGptDefaultUrl;
  const sharedGptClientId = input.sharedGptClientId.trim();

  await prisma.$transaction([
    prisma.appSetting.upsert({
      where: { key: sharedGptUrlSettingKey },
      update: { value: sharedGptUrl },
      create: { key: sharedGptUrlSettingKey, value: sharedGptUrl },
    }),
    prisma.appSetting.upsert({
      where: { key: sharedGptClientIdSettingKey },
      update: { value: sharedGptClientId },
      create: { key: sharedGptClientIdSettingKey, value: sharedGptClientId },
    }),
  ]);
}

export async function getOnboardingSetupStatus(userId: string) {
  const [{ sharedGptUrl, sharedGptClientId }, integrations] = await Promise.all([
    getSharedGptConfig(),
    prisma.integrationToken.findMany({ where: { userId } }),
  ]);
  const connected = new Set(integrations.map((integration) => integration.provider));
  const now = new Date();
  const gptRefreshToken = await prisma.oAuthRefreshToken.findFirst({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
      ...(sharedGptClientId ? { clientId: sharedGptClientId } : {}),
    },
  });

  return {
    sharedGptUrl,
    sharedGptClientId,
    whoopConnected: connected.has(IntegrationProvider.WHOOP),
    ouraConnected: connected.has(IntegrationProvider.OURA),
    hevyConnected: connected.has(IntegrationProvider.HEVY),
    gptConnected: Boolean(gptRefreshToken),
  };
}
