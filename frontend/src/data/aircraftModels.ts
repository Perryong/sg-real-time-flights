export const sharedAircraftModel = {
  file: 'airbus-a320-200.glb',
  name: 'Airbus A320-200',
  credit: 'Model by Airbus5717 · CC BY-NC 4.0',
};
export const fallbackModelFile = 'generic-aircraft.glb';
export const modelFiles = [sharedAircraftModel.file, fallbackModelFile];

const reportedNames = new Map([
  ['A320', sharedAircraftModel.name],
  ['A359', 'Airbus A350-900'],
  ['A35K', 'Airbus A350-1000'],
  ['B77L', 'Boeing 777-200LR'],
  ['B77W', 'Boeing 777-300ER'],
]);

export function reportedAircraftName(type: string | null | undefined) {
  const code = type?.trim().toUpperCase();
  return code ? reportedNames.get(code) ?? code : 'Unknown type';
}
