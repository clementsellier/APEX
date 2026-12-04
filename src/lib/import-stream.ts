import "server-only";
import type { ImportProgress, ProgressReporter } from "@/lib/import-progress";

/** Intervalle minimal entre deux messages d'avancement d'une même étape. */
const THROTTLE_MS = 100;

/**
 * Réponse d'un import : une ligne JSON par étape franchie (`{"progress": …}`), puis le résultat
 * (`{"result": …}`). L'écran affiche ainsi l'avancement réel pendant le traitement.
 */
export function progressResponse<T>(run: (report: ProgressReporter) => Promise<T>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (message: object) =>
        controller.enqueue(encoder.encode(JSON.stringify(message) + "\n"));
      let last: ImportProgress | null = null;
      let lastAt = 0;
      const report: ProgressReporter = (progress) => {
        const now = Date.now();
        const sameStep = last?.step === progress.step;
        const finished = progress.done !== undefined && progress.done === progress.total;
        if (sameStep && !finished && now - lastAt < THROTTLE_MS) return;
        last = progress;
        lastAt = now;
        send({ progress });
      };
      try {
        send({ result: await run(report) });
      } catch (e) {
        console.error(e);
        send({ result: { ok: false, error: "failed" } });
      }
      controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      // no-transform : pas de compression, qui retiendrait les lignes jusqu'à la fin.
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
