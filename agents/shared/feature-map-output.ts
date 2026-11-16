import { asRecord, asString, standardSchema } from "./common";

export interface FeatureMapOutput {
  readonly summary: string;
}

export const featureMapOutputSchema = standardSchema<FeatureMapOutput>(
  (value) => {
    const record = asRecord(value, "feature map output");
    return {
      summary: asString(record.summary, "summary"),
    };
  },
);
