import { describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { AI_MODEL, AiFatalError, askControls, askForms, costOf, estimateCost, TILE, tilesOf, type AiClient, type AiImage } from '../recognize/ai';
import { runPool } from '../recognize/aiRun';
import { applyAiControls, applySuggestions, mergeTerrain, type TerrainFeature } from '../model/terrain';
import { sameNumber } from '../training/review';
import { emptyProject, type ProjectData } from '../model/project';

const image: AiImage = { mediaType: 'image/png', data: 'AAAA' };
function fake(reply: unknown, stop_reason = 'end_turn') {
  const create = vi.fn(async (_body: Record<string, unknown>) => ({ stop_reason, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1000, output_tokens: 100 } }));
  return { create, client: { beta: { messages: { create } } } as unknown as AiClient };
}
const control = (feature?: object) => ({ id: 'a', code: 31, kind: 'control', pos: [0, 0], ...(feature ? { feature } : {}) });
const project = (feature?: object) => ({ ...emptyProject, controls: { a: control(feature) } }) as unknown as ProjectData;
const t = (id: string, type: string, x: number, source: string) => ({ id, type, pos: [x, 0], conf: 0.7, source }) as TerrainFeature;

describe('tekoälyn pyynnöt', () => {
  it('yhdistää vastaukset kuviin ja hylkää kelvottomat', async () => {
    const { client, create } = fake({
      controls: [
        { image: 2, feature: 'notko', confidence: 'high', number: ' 5ab ' },
        { image: 1, feature: 'ei-tietoa', confidence: 'low', number: '?' },
        { image: 9, feature: 'kivi', confidence: 'high', number: '1' },
      ],
    });
    const r = await askControls(client, [image, image, image]);
    expect(r.controls).toEqual([{ type: null, conf: 0, number: null }, { type: 'notko', conf: 0.9, number: '5AB' }, null]);
    expect(r.usage).toEqual({ input: 1000, output: 100 });
    const body = create.mock.calls[0][0];
    expect(body.model).toBe(AI_MODEL);
    expect(body.thinking).toBeUndefined();
  });

  it('rajaa maastonmuodot kuvan sisään ja sallittuihin tyyppeihin', async () => {
    const { client } = fake({ landforms: [{ type: 'nena', x: 10, y: 20, confidence: 'medium' }, { type: 'nena', x: 900, y: 20, confidence: 'high' }, { type: 'kivi', x: 1, y: 1, confidence: 'high' }] });
    const r = await askForms(client, image, { width: 100, height: 100 });
    expect(r.forms.map((f) => [f.type, f.pos])).toEqual([['nena', [10, 20]]]);
  });

  it('hylkää kesken jääneen vastauksen', async () => {
    await expect(askControls(fake({ controls: [] }, 'max_tokens').client, [image])).rejects.toThrow('max_tokens');
  });

  it('avainvirhe on lopullinen', async () => {
    const create = async () => { throw new Anthropic.AuthenticationError(401, undefined, 'invalid', new Headers()); };
    await expect(askControls({ beta: { messages: { create } } } as unknown as AiClient, [image])).rejects.toBeInstanceOf(AiFatalError);
  });
});

describe('ajo ja hinta', () => {
  it('lopettaa avainvirheeseen mutta jatkaa yksittäisen virheen yli', async () => {
    const ok = vi.fn(async () => {});
    const signal = new AbortController().signal;
    const soft = await runPool([async () => { throw new Error('x'); }, ok, ok, ok, ok], () => {}, signal);
    expect([soft.failed, soft.error, ok.mock.calls.length]).toEqual([1, 'x', 4]);
    ok.mockClear();
    const hard = await runPool([async () => { throw new AiFatalError('avain'); }, ...Array(20).fill(ok)], () => {}, signal);
    expect(hard.error).toBe('avain');
    expect(ok.mock.calls.length).toBeLessThan(20);
  });

  it('palat peittävät koko kartan', () => {
    const tiles = tilesOf(1000, 2500, 10);
    expect(tiles[0]).toMatchObject({ x: 0, y: 0, w: TILE.mm * 10 });
    expect(Math.max(...tiles.map((x) => x.x + x.w))).toBe(1000);
    expect(Math.max(...tiles.map((x) => x.y + x.h))).toBe(2500);
    expect(tilesOf(300, 200, 10)).toEqual([{ x: 0, y: 0, w: 300, h: 200 }]);
  });

  it('laskee hinnan', () => {
    expect(costOf({ input: 1e6, output: 1e5 })).toBeCloseTo(6);
    expect(estimateCost(0, 0)).toBe(0);
    expect(estimateCost(40, 0)).toBeGreaterThan(0.1);
    expect(estimateCost(40, 0)).toBeLessThan(2);
  });
});

describe('tulosten yhdistäminen', () => {
  const answer = (type: string | null, conf = 0.9, number: string | null = null) => ({ a: { type, conf, number } }) as Parameters<typeof applyAiControls>[1];

  it('vertaa painettua numeroa tai pelkkää kirjainta', () => {
    expect([sameNumber('14J', 'J'), sameNumber('14J', '14'), sameNumber('14J', 'I'), sameNumber('5ABC', 'B'), sameNumber('7', '8')]).toEqual([true, true, false, true, false]);
  });

  it('ei muuta vahvistettua kohdetta mutta tallentaa numeron', () => {
    const c = applyAiControls(project({ type: 'kivi', conf: 1, source: 'kasin', ok: true }), answer('notko', 0.9, '7')).controls.a;
    expect([c.feature?.type, c.mapNumber]).toEqual(['kivi', '7']);
  });

  it('vahvistaa saman, korvaa epävarman ja jättää ristiriidan käyttäjälle', () => {
    expect(applyAiControls(project({ type: 'kivi', conf: 0.5, source: 'paikallinen' }), answer('kivi')).controls.a.feature?.conf).toBeGreaterThanOrEqual(0.9);
    expect(applyAiControls(project({ type: 'rinne', conf: 0.4, source: 'paikallinen' }), answer('notko')).controls.a.feature).toMatchObject({ type: 'notko', source: 'tekoaly' });
    const clash = applyAiControls(project({ type: 'kivi', conf: 0.9, source: 'paikallinen' }), answer('notko')).controls.a.feature!;
    expect(clash.type).toBe('kivi');
    expect(clash.conf).toBeLessThan(0.6);
  });

  it('uusi paikallinen tunnistus ei korvaa tekoälyn tulkintaa', () => {
    const p = applyAiControls(project(), answer('notko'));
    expect(applySuggestions(p, { a: { type: 'rinne', conf: 0.4 } }).controls.a.feature?.type).toBe('notko');
  });

  it('kummankin lähteen maastokohteet säilyvät', () => {
    const old = [t('l', 'kivi', 0, 'paikallinen'), t('v', 'nena', 50, 'tekoaly'), t('m', 'suo', 100, 'kasin')];
    const ai = mergeTerrain(old, [t('n', 'nena', 200, 'tekoaly'), t('x', 'nena', 101, 'tekoaly')], 5, 'tekoaly');
    expect(ai.map((f) => f.id).sort()).toEqual(['l', 'm', 'n']);
    expect(mergeTerrain(old, [t('u', 'kivi', 10, 'paikallinen')], 5).map((f) => f.id).sort()).toEqual(['m', 'u', 'v']);
    expect(mergeTerrain(old, [t('n', 'nena', 200, 'tekoaly')], 5, 'tekoaly', false).map((f) => f.id)).toContain('v');
  });
});
