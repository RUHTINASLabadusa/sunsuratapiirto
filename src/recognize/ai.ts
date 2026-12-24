import type Anthropic from '@anthropic-ai/sdk';
import type { Point } from '../geo/affine';
import { TERRAIN_TYPES, type TerrainType } from '../model/terrain';

/**
 * Tekoälytunnistus (versio 3, vaihe 5). Karttakuva lähetetään paloina Clauden rajapintaan käyttäjän
 * omalla avaimella suoraan selaimesta. Tässä tiedostossa ovat pyynnöt, vastausten tarkistus ja hinta-arvio.
 */
export const AI_MODEL = 'claude-opus-5-6';
/** Mallin hinta dollareina miljoonalta tokenilta (syöte, tuloste), tarkistettu 12/2026. */
const PRICE = { input: 4, output: 20 };

/** Rastin ympäristö: neliön sivu ISOM-millimetreinä ja lähetettävän kuvan sivu pikseleinä. */
export const CONTROL_CROP = { mm: 20, px: 672, perRequest: 6 };
/** Kartan pala: sivu ja päällekkäisyys ISOM-millimetreinä sekä lähetettävän kuvan sivu pikseleinä. */
export const TILE = { mm: 75, overlap: 5, px: 1400 };

export interface AiImage {
  mediaType: 'image/png' | 'image/jpeg';
  /** Base64 ilman data:-alkua. */
  data: string;
}

export interface AiUsage {
  input: number;
  output: number;
}

export interface AiControl {
  type: TerrainType | null;
  conf: number;
  /** Karttaan painettu rastinumero tai pelkkä hajontakirjain, esim. "14", "5AB" tai "J". */
  number: string | null;
}

export interface AiFeature {
  type: TerrainType;
  pos: Point;
  conf: number;
}

const CONF = { high: 0.9, medium: 0.7, low: 0.45 } as const;
type Level = keyof typeof CONF;
const isLevel = (x: unknown): x is Level => typeof x === 'string' && x in CONF;

/** Maastonmuodot, joita paikallinen tunnistus ei löydä käyristä. */
export const AI_FORMS = ['nena', 'notko', 'satula', 'terassi', 'painanne', 'kuoppa', 'torma', 'valli', 'uoma'] as const satisfies readonly TerrainType[];

const UNKNOWN = 'ei-tietoa';
const typeList = (ids?: readonly string[]) =>
  TERRAIN_TYPES.filter((t) => !ids || ids.includes(t.id))
    .map((t) => `${t.id} = ${t.label}${'isom' in t ? ` (ISOM ${t.isom})` : ''}`)
    .join('\n');

const MAP_INTRO =
  'The images are crops of a Finnish forest orienteering map drawn with ISOM 2017-2 symbols: brown contours (dashed ones are form lines) and knolls, black rock features, paths and man-made objects, blue water and marshes, green vegetation, yellow open land. The course overprint is purple: circles around controls, a triangle at the start, a double circle at the finish, connecting lines, control numbers and hatched forbidden areas. North is up unless the symbols show otherwise.';

const CONTROL_SYSTEM = `${MAP_INTRO}

Each image is centred on one control circle. For every image decide which terrain feature the control is on. The feature is at the exact centre of the image, not merely somewhere inside the circle. When only contours pass through the centre, name the landform they show: a spur (nena), a re-entrant (notko), a saddle (satula), a terrace (terassi) or a plain slope (rinne). Work out uphill and downhill from knolls, marshes, streams and slope lines first.

Feature types:
${typeList()}
${UNKNOWN} = the feature cannot be told from the image

Also read the overprinted purple control number that belongs to the centre circle. It is printed next to that circle, and numbers of neighbouring controls may be visible too. On relay maps a forked control may carry only its fork letter. Copy it as printed, for example "14", "5AB" or "J". Use an empty string when the number is missing, cut off or ambiguous.`;

const FORM_SYSTEM = `${MAP_INTRO}

Find the landforms that an orienteering course planner could use as control sites. Mark each landform at the point where a control would be placed: a spur or a re-entrant at the bend of its contours, a saddle at its middle, a terrace at its centre. Report clear landforms only and leave out plain slopes, knolls, rocks and everything under the course overprint that you cannot see.

Landform types:
${typeList(AI_FORMS)}

Give x and y in pixels of the image, with the origin at the top left corner.`;

const level = { type: 'string', enum: ['high', 'medium', 'low'] };
const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (name: string, properties: Record<string, unknown>) => object({ [name]: { type: 'array', items: object(properties) } });

const CONTROL_SCHEMA = list('controls', {
  image: { type: 'integer' },
  feature: { type: 'string', enum: [...TERRAIN_TYPES.map((t) => t.id), UNKNOWN] },
  confidence: level,
  number: { type: 'string' },
});
const FORM_SCHEMA = list('landforms', { type: { type: 'string', enum: [...AI_FORMS] }, x: { type: 'integer' }, y: { type: 'integer' }, confidence: level });

/** Virhe, jonka jälkeen muitakaan pyyntöjä ei kannata lähettää (avain, saldo, oikeudet). */
export class AiFatalError extends Error {}

export type AiClient = Pick<Anthropic, 'beta'>;

/** Kirjasto ladataan vasta, kun tekoälyä käytetään. Avain on käyttäjän oma ja pysyy tässä selaimessa. */
export async function createAiClient(apiKey: string): Promise<AiClient> {
  const { default: Sdk } = await import('@anthropic-ai/sdk');
  return new Sdk({ apiKey, baseURL: 'https://api.anthropic.com', dangerouslyAllowBrowser: true });
}

async function ask(client: AiClient, system: string, schema: Record<string, unknown>, images: AiImage[], prompt: string, signal?: AbortSignal): Promise<{ data: unknown; usage: AiUsage }> {
  const { default: Sdk } = await import('@anthropic-ai/sdk');
  try {
    const r = await client.beta.messages.create(
      {
        model: AI_MODEL,
        max_tokens: 16000,
        // Jos turvasuodatin hylkää pyynnön, rajapinta ajaa sen itse varamallilla.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
        messages: [
          {
            role: 'user',
            content: [
              ...images.flatMap((im, i) => [
                { type: 'text' as const, text: `Image ${i + 1}:` },
                { type: 'image' as const, source: { type: 'base64' as const, media_type: im.mediaType, data: im.data } },
              ]),
              { type: 'text' as const, text: prompt },
            ],
          },
        ],
      },
      { signal },
    );
    const usage = { input: r.usage.input_tokens, output: r.usage.output_tokens };
    if (r.stop_reason !== 'end_turn') throw new Error(`Tekoäly ei antanut käyttökelpoista vastausta (${r.stop_reason}).`);
    const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return { data: JSON.parse(text), usage };
  } catch (e) {
    if (e instanceof Sdk.AuthenticationError) throw new AiFatalError('API-avain ei kelpaa.');
    if (e instanceof Sdk.PermissionDeniedError) throw new AiFatalError('API-avaimella ei ole oikeutta tähän malliin.');
    // Esimerkiksi saldon loppuminen tulee samana virheenä kuin viallinen pyyntö: kumpikaan ei korjaannu toistamalla.
    if (e instanceof Sdk.BadRequestError) throw new AiFatalError(`Rajapinta hylkäsi pyynnön: ${e.message}`);
    if (e instanceof Sdk.RateLimitError) throw new Error('Rajapinnan käyttöraja tuli vastaan. Yritä hetken päästä uudelleen.');
    if (e instanceof Sdk.APIUserAbortError) throw e;
    if (e instanceof Sdk.APIConnectionError) throw new Error('Yhteys rajapintaan epäonnistui.');
    throw e;
  }
}

const items = (data: unknown, key: string): Record<string, unknown>[] => {
  const v = (data as Record<string, unknown> | null)?.[key];
  return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [];
};

/** Rastien kohteet ja painetut numerot. Tulos on samassa järjestyksessä kuin kuvat (null = ei vastausta). */
export async function askControls(client: AiClient, images: AiImage[], signal?: AbortSignal): Promise<{ controls: (AiControl | null)[]; usage: AiUsage }> {
  const { data, usage } = await ask(client, CONTROL_SYSTEM, CONTROL_SCHEMA, images, `Return one entry for each of the ${images.length} images, with "image" as the image number.`, signal);
  const out: (AiControl | null)[] = images.map(() => null);
  for (const x of items(data, 'controls')) {
    const i = Number(x.image) - 1;
    if (!(i in out) || !isLevel(x.confidence)) continue;
    const type = TERRAIN_TYPES.find((t) => t.id === x.feature)?.id ?? null;
    const number = typeof x.number === 'string' ? x.number.replace(/\s/g, '').toUpperCase() : '';
    out[i] = { type, conf: type ? CONF[x.confidence] : 0, number: /^(\d{1,3}[A-ZÅÄÖ]{0,8}|[A-ZÅÄÖ]{1,8})$/.test(number) ? number : null };
  }
  return { controls: out, usage };
}

/** Kartan palan maastonmuodot, sijainnit kuvan pikseleinä. */
export async function askForms(client: AiClient, image: AiImage, size: { width: number; height: number }, signal?: AbortSignal): Promise<{ forms: AiFeature[]; usage: AiUsage }> {
  const { data, usage } = await ask(client, FORM_SYSTEM, FORM_SCHEMA, [image], `The image is ${size.width} × ${size.height} pixels. List its landforms.`, signal);
  const forms = items(data, 'landforms').flatMap((f): AiFeature[] => {
    const type = AI_FORMS.find((t) => t === f.type);
    const x = Number(f.x), y = Number(f.y);
    if (!type || !isLevel(f.confidence) || !(x >= 0 && x <= size.width && y >= 0 && y <= size.height)) return [];
    // Muodon sijainti ja tulkinta ovat kuvasta arvioituja, joten varmuus on pienempi kuin yksittäisen rastin.
    return [{ type, pos: [x, y], conf: CONF[f.confidence] - 0.1 }];
  });
  return { forms, usage };
}

export interface Tile {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Jakaa kartan neliöpaloihin, jotka menevät reunoiltaan hieman päällekkäin. mm = ISOM-millimetri pikseleinä. */
export function tilesOf(width: number, height: number, mm: number): Tile[] {
  const side = Math.round(TILE.mm * mm), lap = TILE.overlap * mm;
  const starts = (len: number) => {
    const n = Math.max(1, Math.ceil((len - lap) / (side - lap)));
    return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : Math.round((i * (len - side)) / (n - 1))));
  };
  return starts(height).flatMap((y) => starts(width).map((x) => ({ x, y, w: Math.min(side, width), h: Math.min(side, height) })));
}

const imageTokens = (px: number) => Math.ceil(px / 28) ** 2;
export const costOf = (u: AiUsage) => (u.input * PRICE.input + u.output * PRICE.output) / 1e6;

/** Karkea hinta-arvio dollareina. Tulosteen määrä vaihtelee, joten se on arvioitu yläkanttiin. */
export function estimateCost(controls: number, tiles: number): number {
  const requests = Math.ceil(controls / CONTROL_CROP.perRequest);
  return costOf({
    input: requests * 2500 + controls * imageTokens(CONTROL_CROP.px) + tiles * (1500 + imageTokens(TILE.px)),
    output: controls * 600 + tiles * 4000,
  });
}
