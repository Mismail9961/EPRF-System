import { z } from "zod";

import { FBR_ENVIRONMENTS, FBR_REGISTRATION_TYPES } from "@/lib/fbr/constants";
import { isHsCode, isScenarioId } from "@/lib/fbr/payload";

import { optionalText } from "./common";

export const fbrSettingsSchema = z.object({
  fbrEnabled: z.boolean(),
  fbrEnvironment: z.enum(FBR_ENVIRONMENTS, { message: "Choose sandbox or production." }),
  fbrProvince: optionalText("Province", 80),
  fbrBusinessNature: optionalText("Business nature", 120),
  fbrSector: optionalText("Sector", 120),
  fbrSoftwareRegNo: optionalText("Software registration number", 60),
  fbrDefaultScenarioId: z.string().trim().refine((v) => v === "" || isScenarioId(v), "Use a scenario like SN001."),
  fbrLogoUrl: optionalText("Logo", 500),
});
export type FbrSettingsInput = z.infer<typeof fbrSettingsSchema>;

export const fbrTokenSchema = z.object({
  environment: z.enum(FBR_ENVIRONMENTS),
  token: z.string().trim().min(20, "Paste the whole token from IRIS.").max(4000, "That is longer than any FBR token.").regex(/^\S+$/, "A token has no spaces in it."),
});
export type FbrTokenInput = z.infer<typeof fbrTokenSchema>;

export const fbrEnvironmentInput = z.object({ environment: z.enum(FBR_ENVIRONMENTS) });

export const fbrScenarioSchema = z.object({
  id: z.string().trim().min(1),
  scenarioId: z.string().trim().refine((v) => v === "" || isScenarioId(v), "Use a scenario like SN001."),
});

export const fbrPartyFields = {
  fbrProvince: optionalText("Province", 80),
  fbrRegistrationType: z.union([z.literal(""), z.enum(FBR_REGISTRATION_TYPES)]),
};

export const fbrItemFields = {
  hsCode: z.string().trim().refine((v) => v === "" || isHsCode(v), "Use the 8-digit PCT code with a dot, like 0101.2100."),
  fbrUom: optionalText("FBR unit", 120),
  fbrSaleType: optionalText("Sale type", 200),
  sroScheduleNo: optionalText("SRO / schedule number", 120),
  sroItemSerialNo: optionalText("SRO item serial number", 60),
  fbrRetailPrice: z.string().trim().refine((v) => v === "" || /^\d{1,14}(\.\d{1,4})?$/.test(v.replace(/,/g, "")), "Enter the printed retail price per unit."),
};
