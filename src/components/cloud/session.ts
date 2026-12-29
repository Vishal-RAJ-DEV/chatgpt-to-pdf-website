import { createContext } from "react";
export const CloudSession = createContext<{
  userId: string | null;
  login: () => void;
}>({ userId: null, login: () => {} });
