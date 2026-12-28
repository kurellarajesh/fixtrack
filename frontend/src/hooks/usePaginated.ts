import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../api/client";
import type { Page } from "../api/types";

export const PAGE_SIZE = 20;
type Params = Record<string, string | number | boolean | undefined>;

/** Loads a paginated list endpoint. Changing the filters sends the user back to page 1. */
export function usePaginated<T>(path: string, params: Params = {}) {
  const key = JSON.stringify(params);
  const [page, setPage] = useState(1);
  const [state, setState] = useState<{ items: T[]; total: number; loading: boolean; error: string }>({ items: [], total: 0, loading: true, error: "" });

  useEffect(() => setPage(1), [key]);

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    const merged: Params = { ...(JSON.parse(key) as Params), page };
    // Drop empty filters (and unticked checkboxes) so they do not clutter the URL or confuse the API.
    const query = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== "" && v !== undefined && v !== false));
    return api
      .get<Page<T>>(path, { params: query })
      .then(({ data }) => setState({ items: data.items, total: data.total, loading: false, error: "" }))
      .catch((e) => setState({ items: [], total: 0, loading: false, error: errorMessage(e) }));
  }, [path, key, page]);

  useEffect(() => {
    void load();
  }, [load]);

  return { ...state, page, setPage, totalPages: Math.max(1, Math.ceil(state.total / PAGE_SIZE)), reload: load };
}
