import { useContext } from "solid-js";
import { NotebookContext, type NotebookState } from "./state.ts";

export function useNotebook(): NotebookState {
  return useContext(NotebookContext);
}
