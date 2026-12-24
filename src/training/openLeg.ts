import { expandForkings } from '../recognize/course';
import { emptyProject } from '../model/project';
import type { OpenedProject } from '../project/file';
import type { TerrainFeature } from '../model/terrain';
import type { TrainingLeg, TrainingRace } from './library';

/** Opetuskisan osuus avattavaksi projektiksi: kartta, kohdistus ja relay-tieto sekä tarkistettu rata, jos osuus on jo tarkistettu. */
export function legProject(race: TrainingRace, leg: TrainingLeg, image: Blob, terrain?: TerrainFeature[] | null): OpenedProject {
  return {
    projectName: `${race.name} – ${leg.series} ${leg.leg}. osuus`,
    map: {
      name: leg.mapFile.replace(/\.[^.]+$/, ''),
      url: URL.createObjectURL(image),
      width: leg.width,
      height: leg.height,
      bytes: image.size,
      georef: leg.georef,
    },
    project: {
      ...emptyProject,
      ...(leg.review
        ? {
            controls: structuredClone(leg.review.controls),
            courses: [structuredClone(leg.review.course)],
            activeCourseId: leg.review.course.id,
            ...(leg.review.forbidden ? { forbidden: structuredClone(leg.review.forbidden) } : {}),
          }
        : {}),
      ...(terrain?.length ? { terrain } : {}),
      relay: {
        raceId: race.id,
        legId: leg.id,
        raceName: race.name,
        series: leg.series,
        leg: leg.leg,
        eventId: leg.eventId,
        forkings: expandForkings(leg.forkings),
        branches: leg.branches,
      },
    },
    rotation: 0,
    mapOpacity: 0.85,
  };
}

/** Hajontakohdat luettavana tekstinä: "1–2, 4, 6–7". */
export function forkingsText(f: number[][] | null): string {
  if (!f || f.length === 0) return '';
  return f.map((x) => (x.length > 1 ? `${x[0]}–${x[x.length - 1]}` : String(x[0]))).join(', ');
}
