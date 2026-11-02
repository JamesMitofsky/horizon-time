/**
 * Coordinates as the site holds and names them: held to what a shared link may
 * carry, and written out as a place is named on the page. Apart from the
 * shared moment (horizon-moment.ts), whose parser is the better part of the
 * script it loads, so that a page reading Horizon Time where the reader is —
 * which never parses a link — doesn't download it.
 */

/** A located position is held at two decimal places, about a kilometre, since
    whatever the converter holds ends up in its link: a link is made to be
    passed around, and a device fix to four places would hand out the sender's
    street. The sun crosses a kilometre of longitude in about four seconds, so
    the reading barely moves. */
const SHARED_COORDINATE_DECIMALS = 2;

/** A located coordinate as the converter holds it; see
    `SHARED_COORDINATE_DECIMALS`. */
export const roundForSharing = (value: number) =>
  +value.toFixed(SHARED_COORDINATE_DECIMALS);

/** A place as a shared moment names it: by its coordinates rather than by a
    name the link carries, since a link is anyone's to write, and a name in it
    would put their words on this site — `38.91°N, 77.04°W`. */
export const formatCoordinates = (latitude: number, longitude: number) =>
  `${Math.abs(latitude)}°${latitude < 0 ? "S" : "N"}, ${Math.abs(longitude)}°${longitude < 0 ? "W" : "E"}`;

/** A place with no city near it to be named for, named as the converter
    names its own: by the coordinates its reading is taken at, held as a link
    would carry them. Never by the city its zone is named for, which can be a
    thousand kilometres away, under a different sky. */
export const formatPlace = ({
  latitude,
  longitude,
}: {
  latitude: number;
  longitude: number;
}) => formatCoordinates(roundForSharing(latitude), roundForSharing(longitude));
