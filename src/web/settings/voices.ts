// Names for voices, and the voices of Kokoro for servers that have the model
// but don't say what it can do. LocalAI is one.

import type { Voice } from "../../lib/speech.ts";

const KOKORO =
  "af_alloy af_aoede af_bella af_heart af_jessica af_kore af_nicole af_nova af_river af_sarah af_sky am_adam am_echo am_eric am_fenrir am_liam am_michael am_onyx am_puck am_santa bf_alice bf_emma bf_isabella bf_lily bm_daniel bm_fable bm_george bm_lewis ef_dora em_alex em_santa ff_siwis hf_alpha hf_beta hm_omega hm_psi if_sara im_nicola jf_alpha jf_gongitsune jf_nezumi jf_tebukuro jm_kumo pf_dora pm_alex pm_santa zf_xiaobei zf_xiaoni zf_xiaoxiao zf_xiaoyi zm_yunjian zm_yunxi zm_yunxia zm_yunyang";

const ACCENTS: Record<string, string> = {
  a: "American",
  b: "British",
  e: "Spanish",
  f: "French",
  h: "Hindi",
  i: "Italian",
  j: "Japanese",
  p: "Brazilian",
  z: "Chinese",
};

/** "af_bella" is "Bella, American, female". Other names stay as they are. */
export function voiceName({ id, name }: Voice): string {
  const [, accent, sex, own] = id.match(/^([abefhijpz])([fm])_([a-z]+)$/) ?? [];
  if (!own || name !== id) return name;
  return `${own[0].toUpperCase()}${own.slice(1)}, ${ACCENTS[accent]}, ${sex === "f" ? "female" : "male"}`;
}

/** The voices a model is known to have, wherever it runs. */
export function knownVoices(model: string): Voice[] {
  if (!/kokoro/i.test(model)) return [];
  return KOKORO.split(" ").map((id) => ({ id, name: id }));
}
