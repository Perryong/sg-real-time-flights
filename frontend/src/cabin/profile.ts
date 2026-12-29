export type AircraftCabinType = "A320" | "A359" | "A35K" | "B77L" | "B77W";
export type CabinClass = "First" | "Business" | "Premium Economy" | "Economy";
export type SeatDimension = number | readonly [min: number, max: number];

export type CabinSource = {
  readonly label: string;
  readonly url: string;
  readonly checkedOn: string;
};

export type CabinAirframe = {
  readonly lengthM: number;
  readonly cabinLengthM: number;
  readonly cabinStartFromNoseM?: number;
  readonly cabinWidthM: number;
  readonly spanM: number;
  readonly wing: {
    readonly leadingFromNoseM: number;
    readonly trailingFromNoseM: number;
    readonly sweepDeg: number;
  };
};

export type CabinRowSpec = {
  readonly number: number;
  readonly cabinClass: CabinClass;
  readonly groups: readonly string[];
  readonly widthIn?: SeatDimension;
  readonly pitchIn?: SeatDimension;
  readonly longitudinalSpacingM?: number;
  readonly windowless?: string;
  readonly rearFacing?: string;
  readonly featuresBefore?: readonly string[];
};

export type CabinProfile = {
  readonly id: string;
  readonly aircraftType: AircraftCabinType;
  readonly aircraftName: string;
  readonly operator: string;
  readonly configuration: string;
  readonly airframe: CabinAirframe;
  readonly rows: readonly CabinRowSpec[];
  readonly expectedSeats: Readonly<Partial<Record<CabinClass, number>>>;
  readonly sources: readonly CabinSource[];
};
