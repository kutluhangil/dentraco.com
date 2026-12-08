import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import { readAllCollections, toPublicUser } from "@/lib/server/db";

export async function GET() {
  const { user } = await getSessionUser();
  const data = await readAllCollections();
  const isAdmin = user?.role === "admin";

  return NextResponse.json({
    ok: true,
    me: user ? toPublicUser(user) : null,
    hospitals: data.hospitals,
    doctors: data.doctors,
    articles: isAdmin ? data.articles : data.articles.filter((a) => a.published),
    reviews: isAdmin
      ? data.reviews
      : data.reviews.filter((r) => r.status === "published" || (user && r.userId === user.id)),
    users: isAdmin ? data.users.map(toPublicUser) : user ? [toPublicUser(user)] : [],
    appointments: isAdmin
      ? data.appointments
      : user
        ? data.appointments.filter((a) => a.userId === user.id)
        : [],
    activity: isAdmin ? data.activity : [],
  });
}
