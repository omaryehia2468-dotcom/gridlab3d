/* Explainer videos opened from the intro page, one per component, in build order: each video adds one
   part to the station and shows, with two solver runs, what turning its value down or up does.
   The 3D footage is this app's own scene; every curve was computed by the backend (/api/simulate).
   Files: 1280×720, exactly 60 fps, H.264 + AAC. Narration: Kokoro TTS, voice af_heart. The AVR chapter is labelled provisional and the AGC
   gains illustrative, on screen and in the voice. */
export interface TourVideo { id: string; title: string; src: string }

const v = (id: string, title: string, file: string): TourVideo => ({ id, title, src: `/media/tour/${id}_${file}.mp4` });

export const TOUR: TourVideo[] = [
  v("01", "Speed changer", "speed_changer"),
  v("02", "Governor & steam valve", "governor"),
  v("03", "Steam turbine", "turbine"),
  v("04", "Generator rotor", "rotor"),
  v("05", "Loads A · B · C", "loads"),
  v("06", "Frequency sensor & droop", "droop"),
  v("07", "Exciter & AVR", "exciter_avr"),
  v("08", "AGC integral controller", "agc"),
  v("09", "Tie line & second area", "tie_line"),
];
