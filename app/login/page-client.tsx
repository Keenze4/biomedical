"use client";

import * as React from "react";
import {
  PlasmicLogin as PlasmicHomepage,
  DefaultLoginProps as DefaultHomepageProps
} from "../../components/plasmic/blank_project/PlasmicLogin"; // plasmic-import: 6wLS_UiWbe75/render

function ClientHomepage(props: DefaultHomepageProps) {
  return <PlasmicHomepage {...props} />;
}
export { ClientHomepage as ClientLogin };
