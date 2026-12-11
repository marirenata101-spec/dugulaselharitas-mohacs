
const CONSENT_VERSION = "1.0";

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}


export async function GET(request) {
  try {
    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      console.error("Hiányzó Supabase környezeti változó.");

      return Response.json(
        { error: "A szolgáltatás átmenetileg nem elérhető." },
        { status: 500 }
      );
    }

    const url =
      `${supabaseUrl}/rest/v1/reviews` +
      `?select=id,name,message,rating,created_at&approved=eq.true&order=created_at.desc`;

    const response = await fetch(url, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`
      }
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Supabase lekérdezési hiba:", response.status);

      return Response.json(
        { error: "A vélemények betöltése nem sikerült." },
        { status: 500 }
      );
    }

    return Response.json(data);

  } catch (error) {
    console.error("Vélemények lekérdezési hibája:", error.name);

    return Response.json(
      { error: "A vélemények betöltése nem sikerült." },
      { status: 500 }
    );
  }
}


export async function POST(request) {
  try {
    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const resendApiKey = process.env.RESEND_API_KEY;
    const notificationEmail = process.env.REVIEWS_NOTIFICATION_EMAIL;

    if (!supabaseUrl || !serviceKey) {
      console.error("Hiányzó Supabase környezeti változó.");

      return Response.json(
        { error: "A szolgáltatás átmenetileg nem elérhető." },
        { status: 500 }
      );
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return Response.json(
        { error: "Érvénytelen beküldött adatok." },
        { status: 400 }
      );
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json(
        { error: "Érvénytelen beküldött adatok." },
        { status: 400 }
      );
    }

    const name =
      typeof body.name === "string" ? body.name.trim() : "";

    const email =
      typeof body.email === "string" ? body.email.trim() : "";

    const message =
      typeof body.message === "string" ? body.message.trim() : "";

    const rating = Number(body.rating);

    // Adatkezelési hozzájárulás ellenőrzése
    const consentGiven = body.consent_given === true;

    if (!consentGiven) {
      return Response.json(
        {
          error:
            "A vélemény beküldéséhez szükséges az adatkezelési hozzájárulás."
        },
        { status: 400 }
      );
    }

    if (!name || !message) {
      return Response.json(
        { error: "A név és a vélemény megadása kötelező." },
        { status: 400 }
      );
    }

    if (
      name.length > 100 ||
      message.length > 2000 ||
      email.length > 254
    ) {
      return Response.json(
        { error: "A megadott szöveg túl hosszú." },
        { status: 400 }
      );
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json(
        { error: "Érvénytelen e-mail-cím." },
        { status: 400 }
      );
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return Response.json(
        { error: "Érvénytelen értékelés." },
        { status: 400 }
      );
    }

    // Hozzájárulás időpontjának szerveroldali rögzítése
    const consentAt = new Date().toISOString();

    // Vélemény és hozzájárulás mentése
    const response = await fetch(
      `${supabaseUrl}/rest/v1/reviews`,
      {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        },
        body: JSON.stringify({
          name,
          email: email || null,
          message,
          rating,
          approved: false,
          consent_given: true,
          consent_at: consentAt,
          consent_version: CONSENT_VERSION
        })
      }
    );

    if (!response.ok) {
      console.error("Supabase mentési hiba:", response.status);

      return Response.json(
        { error: "A vélemény mentése nem sikerült." },
        { status: 500 }
      );
    }

    // E-mail értesítés küldése
    let notificationSent = false;

    if (resendApiKey && notificationEmail) {
      try {
        const stars =
          "★".repeat(rating) + "☆".repeat(5 - rating);

        const adminUrl =
          "https://dugulaselharitas-mohacs.hu/admin-velemenyek.html";

        const formattedConsentDate =
          new Date(consentAt).toLocaleString("hu-HU", {
            timeZone: "Europe/Budapest"
          });

        const emailResponse = await fetch(
          "https://api.resend.com/emails",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              from:
                "FOLBI Duguláselhárítás <onboarding@resend.dev>",

              to: [notificationEmail],

              subject:
                "FOLBI – Új ügyfélvélemény érkezett – jóváhagyás szükséges",

              html: `
                <h2>FOLBI Duguláselhárítás Mohács és környéke</h2>

                <h3>Új ügyfélvélemény érkezett</h3>

                <p>
                  <strong>Név:</strong>
                  ${escapeHtml(name)}
                </p>

                <p>
                  <strong>Értékelés:</strong>
                  ${stars}
                </p>

                <p>
                  <strong>Vélemény:</strong><br>
                  ${escapeHtml(message).replaceAll("\n", "<br>")}
                </p>

                <hr>

                <h3>Adatkezelési hozzájárulás</h3>

                <p>
                  <strong>Hozzájárulás:</strong> Igen
                </p>

                <p>
                  <strong>Rögzítés időpontja:</strong>
                  ${escapeHtml(formattedConsentDate)}
                </p>

                <p>
                  <strong>Adatkezelési tájékoztató verziója:</strong>
                  ${CONSENT_VERSION}
                </p>

                <p>
                  <a href="https://dugulaselharitas-mohacs.hu/adatkezeles.html">
                    Adatkezelési tájékoztató
                  </a>
                </p>

                <hr>

                <p>
                  <a href="${adminUrl}">
                    Vélemény jóváhagyása vagy elutasítása
                  </a>
                </p>
              `,

              text:
                `FOLBI Duguláselhárítás Mohács és környéke\n\n` +
                `Új ügyfélvélemény érkezett\n\n` +
                `Név: ${name}\n` +
                `Értékelés: ${stars}\n` +
                `Vélemény: ${message}\n\n` +
                `Adatkezelési hozzájárulás: Igen\n` +
                `Rögzítés időpontja: ${formattedConsentDate}\n` +
                `Tájékoztató verziója: ${CONSENT_VERSION}\n\n` +
                `Jóváhagyás vagy elutasítás:\n${adminUrl}`
            })
          }
        );

        notificationSent = emailResponse.ok;

        if (!emailResponse.ok) {
          console.error(
            "Resend értesítési hiba:",
            emailResponse.status
          );
        }

      } catch (emailError) {
        console.error(
          "E-mail értesítési hiba:",
          emailError.name
        );
      }

    } else {
      console.error(
        "Hiányzó Resend értesítési környezeti változó."
      );
    }

    return Response.json(
      {
        success: true,
        message: "A vélemény sikeresen elküldve.",
        notificationSent
      },
      { status: 201 }
    );

  } catch (error) {
    console.error("Véleménybeküldési hiba:", error.name);

    return Response.json(
      { error: "A vélemény elküldése nem sikerült." },
      { status: 500 }
    );
  }
}
