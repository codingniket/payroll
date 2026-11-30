import { HttpError, uploadJob } from "@/lib/server/service";

export const runtime = "nodejs";

type Context = { params: Promise<{ segments: string[] }> };
export async function POST(request: Request, context: Context) {
  try {
    if ((await context.params).segments.join("/") !== "upload") return Response.json({ message: "Payroll lives in your browser session." }, { status: 404 });
    const form = await request.formData();
    const parsed = await uploadJob(form.get("file") as File | null, String(form.get("payrollMonth") ?? ""), String(form.get("manualHolidayDates") ?? "[]"));
    return Response.json(parsed, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const known = error instanceof HttpError ? error : new HttpError("Attendance could not be read.", 500);
    return Response.json({ message: known.message }, { status: known.status });
  }
}
