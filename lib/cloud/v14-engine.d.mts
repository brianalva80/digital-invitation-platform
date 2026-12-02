export const Engine: {
  variants: Record<string, string[]>;
  validate(data: unknown): unknown;
  render(bundle: Record<string, unknown>, data: unknown, slug: string, settings?: Record<string, string>, uploads?: Record<string, string>, experience?: Record<string, unknown>): string;
};
export const Typography: { options: Record<string, string[]> };