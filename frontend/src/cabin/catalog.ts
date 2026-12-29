import type { Mode, Observation } from "../data/types";
import { airbusProfiles } from "./airbusProfiles";
import { boeingProfiles } from "./boeingProfiles";
import type { CabinProfile, CabinSource } from "./profile";
import { verifiedCabinRegistrations, type CabinRegistration } from "./registrations";

export const cabinProfiles: readonly CabinProfile[] = [...airbusProfiles, ...boeingProfiles];
export { verifiedCabinRegistrations } from "./registrations";

export type CabinAvailability =
  | { readonly kind: "example" }
  | { readonly kind: "unavailable" }
  | {
    readonly kind: "verified";
    readonly profile: CabinProfile;
    readonly registration: string;
    readonly registrationSources: readonly CabinSource[];
  };

const normalizeRegistration = (registration: string) => registration.toUpperCase().replace(/[\s-]/g, "");
const profilesById = new Map(cabinProfiles.map(profile => [profile.id, profile]));

export function resolveCabin(
  mode: Mode,
  aircraft: Pick<Observation, "mode" | "registration" | "aircraft_type">,
  at: number,
  registrations: readonly CabinRegistration[] = verifiedCabinRegistrations,
): CabinAvailability {
  if (mode === "simulated") return { kind: "example" };
  if (mode !== "live" || aircraft.mode !== "live" || !aircraft.registration) return { kind: "unavailable" };

  const key = normalizeRegistration(aircraft.registration);
  const matches = registrations.filter(entry => normalizeRegistration(entry.registration) === key
    && Date.parse(entry.validFrom) <= at && at < Date.parse(entry.reviewBy));
  if (matches.length !== 1) return { kind: "unavailable" };

  const [match] = matches;
  const profile = profilesById.get(match.profileId);
  const reportedType = aircraft.aircraft_type?.trim().toUpperCase();
  if (!profile || (reportedType && reportedType !== profile.aircraftType)) return { kind: "unavailable" };

  return { kind: "verified", profile, registration: match.registration, registrationSources: match.sources };
}
