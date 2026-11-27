import "../components/plasmic/blank_project/plasmic.css"; // plasmic-import: waGKKSXzmSj1iRpvSGNoZN/projectcss
import "@/app/globals.css";
import { ClientPlasmicRootProvider } from "@/plasmic-init-client";
export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <ClientPlasmicRootProvider>{children}</ClientPlasmicRootProvider>
      </body>
    </html>
  );
}
