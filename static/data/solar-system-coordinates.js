export const J2000_MEAN_OBLIQUITY_ARCSECONDS = 84381.448;

const J2000_MEAN_OBLIQUITY_RAD = J2000_MEAN_OBLIQUITY_ARCSECONDS * Math.PI / (180 * 3600);
const sinObliquity = Math.sin(J2000_MEAN_OBLIQUITY_RAD);
const cosObliquity = Math.cos(J2000_MEAN_OBLIQUITY_RAD);

export function eclipticToScene(x, y, z = 0) {
  return [
    x,
    y * sinObliquity + z * cosObliquity,
    -y * cosObliquity + z * sinObliquity
  ];
}

export function sceneToEcliptic(x, y, z) {
  return [
    x,
    y * sinObliquity - z * cosObliquity,
    y * cosObliquity + z * sinObliquity
  ];
}
