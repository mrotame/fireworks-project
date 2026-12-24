import { describe, expect, it } from 'vitest';
import {
  isValidExplosionScalePct,
  resolveCueBurstDepth,
  resolveLayerBurstDepth,
  resolveProjectBurstDepth,
  sanitizeExplosionScalePct,
} from '../../src/show/BurstDepth';
import { launchDepthCmToWorldZ, resolveLayerLaunchDepth } from '../../src/show/LaunchDepth';
import { SHOW_LIMITS } from '../../src/show/ShowTypes';
import { createDefaultShowProject } from '../../src/show/ShowStore';

describe('BurstDepth (cascata Camada -> Projeto -> Plano de Partida + escala de explosão)', () => {
  it('expõe limites de escala de explosão em SHOW_LIMITS (25..400, padrão 100)', () => {
    expect(SHOW_LIMITS.MIN_EXPLOSION_SCALE_PCT).toBe(25);
    expect(SHOW_LIMITS.MAX_EXPLOSION_SCALE_PCT).toBe(400);
    expect(SHOW_LIMITS.DEFAULT_EXPLOSION_SCALE_PCT).toBe(100);
  });

  it('resolveProjectBurstDepth: ausente => auto (sem valor próprio); definido => fixed', () => {
    const project = createDefaultShowProject();

    const auto = resolveProjectBurstDepth(project.settings);
    expect(auto.mode).toBe('auto');
    expect(auto.configuredCm).toBeNull();

    project.settings.burstDepthCm = 900;
    const fixed = resolveProjectBurstDepth(project.settings);
    expect(fixed.mode).toBe('fixed');
    expect(fixed.configuredCm).toBe(900);

    // Valor não-finito no estado é tratado como ausente (auto), nunca crasha
    project.settings.burstDepthCm = Number.NaN;
    const nan = resolveProjectBurstDepth(project.settings);
    expect(nan.mode).toBe('auto');
    expect(nan.configuredCm).toBeNull();
  });

  it('resolveLayerBurstDepth: override de camada > fixo do projeto > auto no plano de partida', () => {
    const project = createDefaultShowProject();
    const layer = project.layers[0];

    // 1. Nada configurado (nem projeto nem camada) => auto no plano de partida efetivo
    const auto = resolveLayerBurstDepth(project, layer);
    expect(auto.mode).toBe('auto');
    expect(auto.source).toBe('launch-plane');
    expect(auto.configuredCm).toBeNull();

    // Invariante FR-003: auto => effectiveCm/worldZ idênticos ao resolveLayerLaunchDepth
    const launch = resolveLayerLaunchDepth(project, layer);
    expect(auto.effectiveCm).toBe(launch.effectiveCm);
    expect(auto.worldZ).toBe(launch.worldZ);

    // 2. Projeto fixo => camada herda do projeto (source 'project')
    project.settings.burstDepthCm = 1500;
    const inherited = resolveLayerBurstDepth(project, layer);
    expect(inherited.mode).toBe('fixed');
    expect(inherited.source).toBe('project');
    expect(inherited.effectiveCm).toBe(1500);
    expect(inherited.worldZ).toBe(launchDepthCmToWorldZ(1500));

    // 3. Override de camada vence projeto e plano de partida (source 'layer')
    layer.burstDepthCm = 2800;
    const own = resolveLayerBurstDepth(project, layer);
    expect(own.mode).toBe('fixed');
    expect(own.source).toBe('layer');
    expect(own.configuredCm).toBe(2800);
    expect(own.effectiveCm).toBe(2800);
    expect(own.worldZ).toBe(launchDepthCmToWorldZ(2800));

    // 4. Camada de áudio sem override nunca tem valor próprio (guard vive no mutator/decoder,
    //    mas o resolver em auto continua espelhando o plano de partida da camada)
    delete project.settings.burstDepthCm;
    const audioLayer = { ...layer, id: 'layer-a', name: 'Áudio', kind: 'audio' as const };
    delete audioLayer.burstDepthCm;
    const audioAuto = resolveLayerBurstDepth(project, audioLayer);
    expect(audioAuto.source).toBe('launch-plane');
  });

  it('resolveCueBurstDepth: segue track -> camada com fallback à primeira camada (paridade com launch depth)', () => {
    const project = createDefaultShowProject();
    project.layers.push({
      id: 'layer-2',
      name: 'Camada 2',
      collapsed: false,
      visible: true,
      burstDepthCm: 3000,
    });
    project.tracks.push({ id: 'track-2', layerId: 'layer-2', name: 'Faixa 2' });

    const cueL1 = { trackId: 'track-1' };
    const cueL2 = { trackId: 'track-2' };
    const cueUnknown = { trackId: 'track-inexistente' };

    // Camada 1 sem override + projeto auto => auto (plano de partida)
    const r1 = resolveCueBurstDepth(project, cueL1);
    expect(r1.source).toBe('launch-plane');

    // Camada 2 com override próprio => fixed/source 'layer'
    const r2 = resolveCueBurstDepth(project, cueL2);
    expect(r2.mode).toBe('fixed');
    expect(r2.source).toBe('layer');
    expect(r2.effectiveCm).toBe(3000);

    // Track inexistente => fallback à primeira camada (paridade com resolveCueLaunchDepth)
    const rUnknown = resolveCueBurstDepth(project, cueUnknown);
    const rLayer1 = resolveLayerBurstDepth(project, project.layers[0]);
    expect(rUnknown.source).toBe(rLayer1.source);
    expect(rUnknown.effectiveCm).toBe(rLayer1.effectiveCm);

    // Invariante FR-003 em modo auto: efetivo idêntico ao resolver de partida da camada
    const launchL2 = resolveLayerLaunchDepth(project, project.layers[0]);
    expect(r1.effectiveCm).toBe(launchL2.effectiveCm);
    expect(r1.worldZ).toBe(launchL2.worldZ);
  });

  it('resolveCueBurstDepth marca oclusão pela curvatura do mar (night-beach) e nunca em black', () => {
    const project = createDefaultShowProject();
    project.settings.scenario = 'night-beach';

    const near = resolveCueBurstDepth(project, { trackId: 'track-1' });
    expect(near.isBehindHorizon).toBe(false); // auto night-beach => 1500 cm (mar próximo)

    project.settings.burstDepthCm = 50000; // atrás do horizonte (~24720 cm)
    const behind = resolveCueBurstDepth(project, { trackId: 'track-1' });
    expect(behind.isBehindHorizon).toBe(true);

    project.settings.scenario = 'black';
    const black = resolveCueBurstDepth(project, { trackId: 'track-1' });
    expect(black.isBehindHorizon).toBe(false);
  });

  it('sanitizeExplosionScalePct: clamp 25..400, inteiro; não-finito => 100', () => {
    expect(sanitizeExplosionScalePct(100)).toBe(100);
    expect(sanitizeExplosionScalePct(150)).toBe(150);
    expect(sanitizeExplosionScalePct(24)).toBe(25);
    expect(sanitizeExplosionScalePct(-10)).toBe(25);
    expect(sanitizeExplosionScalePct(401)).toBe(400);
    expect(sanitizeExplosionScalePct(99999)).toBe(400);
    // Arredonda para inteiro (percentual discreto na UI)
    expect(sanitizeExplosionScalePct(137.4)).toBe(137);
    expect(sanitizeExplosionScalePct(137.6)).toBe(138);
    // Não-finito nunca polui o estado
    expect(sanitizeExplosionScalePct(Number.NaN)).toBe(100);
    expect(sanitizeExplosionScalePct(Number.POSITIVE_INFINITY)).toBe(100);
  });

  it('isValidExplosionScalePct segue o padrão de isValidLaunchDepthCm (type guard estrito)', () => {
    expect(isValidExplosionScalePct(25)).toBe(true);
    expect(isValidExplosionScalePct(400)).toBe(true);
    expect(isValidExplosionScalePct(100)).toBe(true);
    expect(isValidExplosionScalePct(24.9)).toBe(false);
    expect(isValidExplosionScalePct(400.1)).toBe(false);
    expect(isValidExplosionScalePct(Number.NaN)).toBe(false);
    expect(isValidExplosionScalePct('100')).toBe(false);
    expect(isValidExplosionScalePct(undefined)).toBe(false);
  });
});