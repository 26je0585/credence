/**
 * Credence email webhook for Gmail.
 *
 * Store the same random value used by CREDENCE_EMAIL_SHARED_SECRET in
 * Apps Script > Project Settings > Script Properties as CREDENCE_SHARED_SECRET.
 * Deploy as a web app that executes as the script owner.
 */
function doPost(e) {
  try {
    const payload = JSON.parse(
      e && e.postData && e.postData.contents
        ? e.postData.contents
        : "{}",
    );

    const expectedSecret = PropertiesService
      .getScriptProperties()
      .getProperty("CREDENCE_SHARED_SECRET");

    if (!expectedSecret || payload.secret !== expectedSecret) {
      return jsonResponse({ success: false, error: "Unauthorized" });
    }

    // The quota endpoint is authenticated and returns only the remaining
    // recipient allowance; it never accepts or sends an email.
    if (payload.action === "quota_status") {
      return jsonResponse({
        success: true,
        remainingRecipients: MailApp.getRemainingDailyQuota(),
      });
    }

    const to = String(payload.to || "").trim();
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return jsonResponse({ success: false, error: "Invalid recipient" });
    }

    const remainingBeforeSend = MailApp.getRemainingDailyQuota();
    if (remainingBeforeSend < 1) {
      return jsonResponse({
        success: false,
        error: "Daily Gmail recipient quota is exhausted.",
        remainingRecipients: remainingBeforeSend,
      });
    }

    const emailType = payload.emailType || payload.action || "participant_ticket";
    const email = buildEmail(emailType, payload);

    MailApp.sendEmail(to, email.subject, email.textBody, {
      htmlBody: email.htmlBody,
      name: "Credence Events",
      inlineImages: email.inlineImages || {},
      attachments: email.attachments || [],
    });

    return jsonResponse({
      success: true,
      remainingRecipients: MailApp.getRemainingDailyQuota(),
    });
  } catch (error) {
    console.error("Credence email webhook failed.");
    return jsonResponse({ success: false, error: "Email could not be sent" });
  }
}

function buildEmail(emailType, payload) {
  const attendeeName = String(payload.attendeeName || "there");
  const eventTitle = plainText(payload.eventTitle || "Your event");
  const htmlEventTitle = safeText(eventTitle);
  const eventDate = plainText(payload.eventDate || "To be announced");
  const htmlEventDate = safeText(eventDate);
  const venue = plainText(payload.venue || "To be announced");
  const htmlVenue = safeText(venue);

  if (emailType === "staff_invitation") {
    const organizerName = plainText(payload.organizerName || "The event organizer");
    const htmlOrganizerName = safeText(organizerName);
    const invitationLink = plainText(payload.staffInvitationLink || "");
    const htmlInvitationLink = safeAttribute(invitationLink);
    const expiry = plainText(payload.invitationExpiresAt || "24 hours from issue");
    const htmlExpiry = safeText(expiry);

    return {
      subject: "Invitation to join the event staff — " + eventTitle,
      textBody:
        "Hello,\n\n" + organizerName + " invited you to help manage " + eventTitle +
        ".\nEvent date: " + eventDate + "\n\nAccept your invitation: " + invitationLink +
        "\n\nThis invitation expires at: " + expiry +
        "\n\nIf you were not expecting this invitation, you can ignore this email.",
      htmlBody: shell(
        "Staff invitation",
        "Hello " + attendeeName + ",",
        "<p>" + htmlOrganizerName + " invited you to help manage <strong>" + htmlEventTitle +
          "</strong>.</p><p><strong>Event date:</strong> " + htmlEventDate +
          "</p><p><a href=\"" + htmlInvitationLink +
          "\" style=\"display:inline-block;padding:12px 18px;border-radius:9px;background:#6d55cc;color:#fff;text-decoration:none;font-weight:700\">Accept invitation</a></p><p>This link expires at " + htmlExpiry +
          ". If you were not expecting this invitation, you can ignore this email.</p>",
      ),
    };
  }

  if (emailType === "staff_assignment") {
    const organizerName = plainText(payload.organizerName || "The event organizer");
    const htmlOrganizerName = safeText(organizerName);
    return {
      subject: "You have been assigned to " + eventTitle,
      textBody:
        "Hello " + attendeeName + ",\n\n" + organizerName +
        " assigned you to help with " + eventTitle + ".\nEvent date: " + eventDate +
        "\nVenue: " + venue + "\n\nSign in to your Credence staff account to view the event.",
      htmlBody: shell(
        "Staff assignment",
        "Hello " + attendeeName + ",",
        "<p>You have been assigned to help with <strong>" + htmlEventTitle +
          "</strong>.</p><p><strong>Event date:</strong> " + htmlEventDate +
          "<br><strong>Venue:</strong> " + htmlVenue +
          "</p><p>Sign in to your Credence staff account to view the event.</p>",
      ),
    };
  }

  if (emailType === "checkin_confirmation") {
    const checkInTime = plainText(payload.checkInTime || "Just now");
    const htmlCheckInTime = safeText(checkInTime);
    return {
      subject: "Check-in confirmed — " + eventTitle,
      textBody:
        "Hello " + attendeeName + ",\n\nYour check-in for " + eventTitle +
        " has been confirmed.\nEvent date: " + eventDate + "\nVenue: " + venue +
        "\nCheck-in time: " + checkInTime + "\n\nThank you for attending.",
      htmlBody: shell(
        "Check-in confirmed",
        "Hello " + attendeeName + ",",
        "<p>Your check-in for <strong>" + htmlEventTitle +
          "</strong> has been confirmed.</p><p><strong>Event date:</strong> " + htmlEventDate +
          "<br><strong>Venue:</strong> " + htmlVenue +
          "<br><strong>Check-in time:</strong> " + htmlCheckInTime +
          "</p><p>Thank you for attending.</p>",
      ),
    };
  }

  if (emailType === "certificate_delivery") {
    const certificateNumber = plainText(payload.certificateNumber || "");
    const htmlCertificateNumber = safeText(certificateNumber);
    const feedbackUrl = plainText(payload.feedbackUrl || "");
    const hasFeedbackUrl = /^https?:\/\//i.test(feedbackUrl);
    const htmlFeedbackUrl = safeAttribute(feedbackUrl);
    const feedbackText = hasFeedbackUrl
      ? "\n\nShare your experience: " + feedbackUrl +
        "\nOpen the link and enter the ticket code from your original Credence ticket email to submit your rating and feedback."
      : "";
    const feedbackHtml = hasFeedbackUrl
      ? "<p style=\"margin-top:24px\"><strong>Share your experience</strong></p><p>We would appreciate your feedback to help improve future events. Open the link below and enter the ticket code from your original Credence ticket email.</p><p><a href=\"" + htmlFeedbackUrl + "\" style=\"display:inline-block;padding:12px 18px;border-radius:9px;background:#6d55cc;color:#fff;text-decoration:none;font-weight:700\">Submit event feedback</a></p>"
      : "";
    const pdfBytes = Utilities.base64Decode(String(payload.pdfBase64 || ""));
    if (!pdfBytes.length) {
      throw new Error("Certificate PDF attachment is missing.");
    }

    const certificatePdf = Utilities.newBlob(
      pdfBytes,
      "application/pdf",
      "Credence-Certificate-" + certificateNumber + ".pdf",
    );

    return {
      subject: "Your participation certificate — " + eventTitle,
      textBody:
        "Hello " + attendeeName + ",\n\nYour participation certificate for " +
        eventTitle + " is attached to this email.\nCertificate ID: " +
        certificateNumber + "\nEvent date: " + eventDate +
        "\n\nYou can verify the certificate using the QR code printed on it." +
        feedbackText,
      htmlBody: shell(
        "Your certificate is ready",
        "Hello " + attendeeName + ",",
        "<p>Your participation certificate for <strong>" + htmlEventTitle +
          "</strong> is attached.</p><p><strong>Certificate ID:</strong> " +
          htmlCertificateNumber + "<br><strong>Event date:</strong> " + htmlEventDate +
          "</p><p>Use the QR code on the certificate to verify it.</p>" + feedbackHtml,
      ),
      attachments: [certificatePdf],
    };
  }

  // The participant ticket request does not set emailType. This is the default.
  const ticketCode = plainText(payload.ticketCode || "");
  const htmlTicketCode = safeText(ticketCode);
  const qrBase64 = String(payload.qrBase64 || "");
  const inlineImages = {};
  let qrHtml = "";

  if (qrBase64) {
    const qrBlob = Utilities.newBlob(
      Utilities.base64Decode(qrBase64),
      "image/png",
      "credence-ticket-qr.png",
    );
    inlineImages.ticketQr = qrBlob;
    qrHtml = "<p style=\"text-align:center\"><img src=\"cid:ticketQr\" alt=\"Ticket QR code\" width=\"220\" height=\"220\"></p>";
  }

  return {
    subject: "Your event ticket — " + eventTitle,
    textBody:
      "Hello " + attendeeName + ",\n\nYour registration for " + eventTitle +
      " is confirmed.\nEvent date: " + eventDate + "\nVenue: " + venue +
      "\nTicket code: " + ticketCode +
      "\n\nKeep this code safe and present the QR code at check-in.",
    htmlBody: shell(
      "Your event ticket",
      "Hello " + attendeeName + ",",
      "<p>Your registration for <strong>" + htmlEventTitle +
        "</strong> is confirmed.</p><p><strong>Event date:</strong> " + htmlEventDate +
        "<br><strong>Venue:</strong> " + htmlVenue +
        "</p>" + qrHtml +
        "<p><strong>Ticket code:</strong><br><span style=\"font-family:monospace;word-break:break-all\">" + htmlTicketCode +
        "</span></p><p>Keep this code safe and present your QR code at check-in.</p>",
    ),
    inlineImages: inlineImages,
  };
}

function shell(heading, greeting, content) {
  return "<!doctype html><html><body style=\"margin:0;padding:24px;background:#f5f6fb;font-family:Arial,sans-serif;color:#172033\">" +
    "<div style=\"max-width:600px;margin:0 auto;padding:28px;border:1px solid #e4e7ef;border-radius:16px;background:#fff\">" +
    "<p style=\"margin:0 0 18px;color:#6d55cc;font-weight:800;letter-spacing:2px\">CREDENCE</p>" +
    "<h1 style=\"font-size:22px;margin:0 0 20px\">" + safeText(heading) + "</h1>" +
    "<p>" + safeText(greeting) + "</p>" + content +
    "<p style=\"margin-top:28px;color:#667085;font-size:12px\">This is an automated message from Credence.</p>" +
    "</div></body></html>";
}

// Subjects and plain-text bodies must not contain HTML codes or injected lines.
function plainText(value) {
  return String(value).replace(/[\r\n]+/g, " ");
}

function safeText(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeAttribute(value) {
  const text = safeText(value);
  return /^https?:\/\//i.test(String(value || "")) ? text : "#";
}

function jsonResponse(value) {
  return ContentService
    .createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
