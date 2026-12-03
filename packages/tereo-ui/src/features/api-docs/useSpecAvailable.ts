import { useQuery } from "@tanstack/react-query";
import axios from "axios";

// A missing spec is not a 404: both core and the dev server answer unknown
// paths under the UI with index.html, so an HTML response means "absent".
const fetchSpecAvailable = async (url: string): Promise<boolean> => {
  const res = await axios.head(url, { validateStatus: () => true });
  const contentType = String(res.headers["content-type"] ?? "");
  return (
    res.status >= 200 && res.status < 300 && !contentType.includes("text/html")
  );
};

export const useSpecAvailable = (url: string) =>
  useQuery({
    queryKey: ["api-docs", "spec-available", url],
    queryFn: () => fetchSpecAvailable(url),
    staleTime: Infinity,
    retry: false,
  });
