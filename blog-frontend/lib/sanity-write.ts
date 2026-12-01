
import "server-only";
import { createClient } from "@sanity/client";

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET;
const apiVersion = process.env.NEXT_PUBLIC_SANITY_API_VERSION;
const token = process.env.SANITY_WRITE_TOKEN;

if (!projectId) {
  throw new Error("NEXT_PUBLIC_SANITY_PROJECT_ID is not configured.");
}

if (!dataset) {
  throw new Error("NEXT_PUBLIC_SANITY_DATASET is not configured.");
}

if (!apiVersion) {
  throw new Error("NEXT_PUBLIC_SANITY_API_VERSION is not configured.");
}

if (!token) {
  throw new Error("SANITY_WRITE_TOKEN is not configured.");
}

export const writeClient = createClient({
  projectId,
  dataset,
  apiVersion,
  token,
  useCdn: false,
});
