"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createConfig, http, WagmiProvider } from "wagmi";
import { useState } from "react";
import { arcMainnet } from "../lib/arc";

const config = createConfig({
  chains: [arcMainnet],
  transports: { [arcMainnet.id]: http() },
  multiInjectedProviderDiscovery: true,
  ssr: true,
});

export default function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
            retry: 1,
            staleTime: 5_000,
          },
          mutations: { retry: 0 },
        },
      }),
  );

  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
