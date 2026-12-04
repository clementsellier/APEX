// Avancement d'un import, partagé entre le serveur (qui le diffuse) et l'écran (qui l'affiche).

export type ImportStep = "upload" | "read" | "analyze" | "write";
export type ImportProgress = { step: ImportStep; done?: number; total?: number };
export type ProgressReporter = (progress: ImportProgress) => void;

/**
 * Envoie le formulaire et suit l'avancement : l'envoi du fichier (XMLHttpRequest, seul à donner
 * la progression d'un envoi), puis les étapes que le serveur diffuse ligne par ligne (NDJSON).
 * La dernière ligne porte le résultat de l'import.
 */
export function postWithProgress<T>(
  url: string,
  data: FormData,
  onProgress: (progress: ImportProgress) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let read = 0;
    let result: { value: T } | null = null;
    const consume = () => {
      const text = xhr.responseText;
      const end = text.lastIndexOf("\n");
      if (end < read) return;
      for (const line of text.slice(read, end).split("\n")) {
        if (!line) continue;
        try {
          const message = JSON.parse(line) as { progress?: ImportProgress; result?: T };
          if (message.progress) onProgress(message.progress);
          if ("result" in message) result = { value: message.result as T };
        } catch {
          // Ligne incomplète ou réponse inattendue (page de connexion…) : ignorée.
        }
      }
      read = end + 1;
    };
    xhr.upload.onprogress = (e) =>
      onProgress({
        step: "upload",
        done: e.loaded,
        total: e.lengthComputable ? e.total : undefined,
      });
    xhr.upload.onload = () => onProgress({ step: "read" });
    xhr.onprogress = consume;
    xhr.onload = () => {
      consume();
      if (xhr.status === 200 && result) resolve(result.value);
      else reject(new Error(String(xhr.status)));
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.open("POST", url);
    xhr.send(data);
  });
}
