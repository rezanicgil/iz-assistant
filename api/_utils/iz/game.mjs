// What the page and the server share about the game in the post about lies. The page must not load the model.
import ref from "./reference.json" with { type: "json" };

export const PROJECTS = ["chain-master", "poppy", "adalara"];
export const LONGEST = 200;
/** Everything the check may read about a project, as [id, [project, name, text]]. */
export const lines = (project, lang) =>
  Object.entries(ref.languages[lang].facts).filter(([id]) => id.startsWith(`${project}.`));
