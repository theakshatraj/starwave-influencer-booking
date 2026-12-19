const express = require("express");
require("dotenv").config();
const fileUploader = require("express-fileupload");
const path = require("path");
const cloudinary = require("cloudinary").v2;
const configureAuth = require("./auth");
const createMailer = require("./mail");
const { creatorEmails } = require("./demo");
const { createPool, databaseError, DatabaseConfigError } = require("./database/connection");

const app = express();
const PORT = process.env.PORT || 3000;
if (process.env.RENDER === "true") app.set("trust proxy", 1);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const publicDir = path.join(__dirname, "public");
for (const folder of ["data", "pics", "script", "styles", "uploads"]) {
  app.use("/" + folder, express.static(path.join(publicDir, folder), { index: false }));
}

const mailer = createMailer();

let mysql;
try {
  mysql = createPool();
} catch (error) {
  console.error(`Database configuration failed. ${databaseError(error)}`);
  process.exit(1);
}
const db = mysql.promise();
const { initialize, requireRole, rateLimit } = configureAuth(app, db, mailer.send);

const client = requireRole(["Client"]);
const influencer = requireRole(["influencer"]);
const admin = requireRole(["Admin"]);
const uploadProfile = fileUploader({ limits: { fileSize: 5 * 1024 * 1024 }, abortOnLimit: true });

for (const page of ["index.html", "reset.html"]) {
  const routes = page === "index.html" ? ["/", "/index.html"] : "/reset.html";
  app.get(routes, (req, res) => {
    res.set("Referrer-Policy", "no-referrer").sendFile(path.join(publicDir, page));
  });
}

const privatePages = {
  Admin: ["admin-dash.html", "admin-users.html", "admin-all-influ.html", "admin-all-clients.html"],
  Client: ["client-Dash.html", "client-Profile.html", "infl-finder.html", "saved-influ.html"],
  influencer: ["Infl-Dash.html", "Infl-Profile.html", "event-manager.html"],
};
const pageAliases = {
  "admin-dash.html": ["/admin-dashboard", "/admin-dashboard.html"],
  "Infl-Dash.html": ["/influencer-dashboard"],
  "infl-finder.html": ["/infl-finder"],
};
for (const [role, pages] of Object.entries(privatePages)) {
  for (const page of pages) {
    app.get(["/" + page, ...(pageAliases[page] || [])], requireRole([role], { page: true }), (req, res) => {
      res.sendFile(path.join(publicDir, page));
    });
  }
}

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

app.post("/profile-submit", influencer, uploadProfile, (req, res, next) => {
  req.body.emailid = req.user.email;
  next();
}, async (req, res) => {




  // Check if file was uploaded
  if (!req.files || !req.files.picUpload) {
    return res.status(400).json({ 
      status: "error", 
      message: "Profile picture is required for new profiles." 
    });
  }

  const file = req.files.picUpload;

  // Validate file type
  if (!file.mimetype.startsWith("image/")) {
    return res.status(400).json({ 
      status: "error", 
      message: "Please upload an image file." 
    });
  }

  try {
    // Prepare upload source for Cloudinary
    let uploadSource;
    
    if (file.tempFilePath) {
      // Use file path if available (when using temp files)
      uploadSource = file.tempFilePath;
    } else {
      // Convert buffer to data URI
      const base64Data = file.data.toString('base64');
      uploadSource = `data:${file.mimetype};base64,${base64Data}`;
    }

    // Upload to Cloudinary
    const cloudinaryResult = await cloudinary.uploader.upload(uploadSource, {
      folder: "influencer_profiles",
      resource_type: "image",
      use_filename: true,
      unique_filename: false,
    });

    // Extract form data
    const {
      emailid,
      name,
      gender,
      dob,
      address,
      city,
      contact,
      field,
      insta,
      youtube,
      otherinfo,
    } = req.body;

    // Validate required fields
    if (!emailid || !name || !dob || !address || !city || !contact) {
      return res.status(400).json({
        status: "error",
        message: "Missing required fields: emailid, name, dob, address, city, contact are required."
      });
    }

    // Check if profile already exists
    const checkQuery = "SELECT emailid FROM iprofile WHERE emailid = ?";
    mysql.query(checkQuery, [emailid], (checkErr, checkResult) => {
      if (checkErr) {
        console.error("Database check error:", databaseError(checkErr));
        return res.status(500).json({ 
          status: "error", 
          message: databaseError(checkErr)
        });
      }

      if (checkResult.length > 0) {
        return res.status(400).json({
          status: "error",
          message: "Profile already exists for this email. Use update instead."
        });
      }

      // Insert new profile
      const insertQuery = `
        INSERT INTO iprofile (emailid, name, gender, dob, address, city, contact, field, insta, youtube, otherinfo, picpath)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const values = [
        emailid,
        name || '',
        gender || '',
        dob,
        address,
        city,
        contact,
        field || '',
        insta || '',
        youtube || '',
        otherinfo || '',
        cloudinaryResult.secure_url
      ];

      mysql.query(insertQuery, values, (insertErr, insertResult) => {
        if (insertErr) {
          console.error("Database insert error:", databaseError(insertErr));
          return res.status(500).json({ 
            status: "error", 
            message: databaseError(insertErr)
          });
        }

        res.json({
          status: "success",
          message: "Profile created successfully!",
          picpath: cloudinaryResult.secure_url
        });
      });
    });

  } catch (cloudinaryErr) {
    console.error("Cloudinary upload failed:", cloudinaryErr.name || "UploadError");
    return res.status(500).json({ 
      status: "error", 
      message: "Image upload failed."
    });
  }
});

// Fixed profile update route
app.post("/profile-update", influencer, uploadProfile, (req, res, next) => {
  req.body.emailid = req.user.email;
  next();
}, async (req, res) => {




  const { emailid } = req.body;

  if (!emailid) {
    return res.status(400).json({ 
      status: "error", 
      message: "Email ID is required for update." 
    });
  }

  let fileUrl = null;

  const performUpdate = async () => {
    try {
      const {
        name,
        gender,
        dob,
        address,
        city,
        contact,
        field,
        insta,
        youtube,
        otherinfo,
      } = req.body;

      // Build dynamic update query
      const fieldsToUpdate = [];
      const params = [];

      // Only update fields that have values
      if (name && name.trim() !== "") {
        fieldsToUpdate.push("name = ?");
        params.push(name.trim());
      }
      
      if (gender && gender.trim() !== "") {
        fieldsToUpdate.push("gender = ?");
        params.push(gender.trim());
      }
      
      if (dob && dob.trim() !== "") {
        fieldsToUpdate.push("dob = ?");
        params.push(dob.trim());
      }
      
      if (address && address.trim() !== "") {
        fieldsToUpdate.push("address = ?");
        params.push(address.trim());
      }
      
      if (city && city.trim() !== "") {
        fieldsToUpdate.push("city = ?");
        params.push(city.trim());
      }
      
      if (contact && contact.trim() !== "") {
        fieldsToUpdate.push("contact = ?");
        params.push(contact.trim());
      }
      
      // Handle field properly
      if (field !== undefined && field !== null && field !== "") {
        fieldsToUpdate.push("field = ?");
        params.push(field.toString().trim());
      }
      
      if (insta && insta.trim() !== "") {
        fieldsToUpdate.push("insta = ?");
        params.push(insta.trim());
      }
      
      if (youtube && youtube.trim() !== "") {
        fieldsToUpdate.push("youtube = ?");
        params.push(youtube.trim());
      }
      
      if (otherinfo && otherinfo.trim() !== "") {
        fieldsToUpdate.push("otherinfo = ?");
        params.push(otherinfo.trim());
      }
      
      // Add picture path if uploaded
      if (fileUrl) {
        fieldsToUpdate.push("picpath = ?");
        params.push(fileUrl);
      }

      if (fieldsToUpdate.length === 0) {
        return res.status(400).json({
          status: "error",
          message: "No valid fields provided for update.",
        });
      }

      // First check if profile exists
      const checkQuery = "SELECT emailid FROM iprofile WHERE emailid = ?";
      mysql.query(checkQuery, [emailid], (checkErr, checkResult) => {
        if (checkErr) {
          console.error("Database check error:", databaseError(checkErr));
          return res.status(500).json({ 
            status: "error", 
            message: databaseError(checkErr)
          });
        }

        if (checkResult.length === 0) {
          return res.status(404).json({
            status: "error",
            message: "No profile found with the provided email ID.",
          });
        }

        // Perform update
        const updateQuery = `UPDATE iprofile SET ${fieldsToUpdate.join(", ")} WHERE emailid = ?`;
        params.push(emailid);



        mysql.query(updateQuery, params, (updateErr, result) => {
          if (updateErr) {
            console.error("Database update error:", databaseError(updateErr));
            return res.status(500).json({ 
              status: "error", 
              message: databaseError(updateErr)
            });
          }

          res.json({
            status: "success",
            message: "Profile updated successfully!",
            picpath: fileUrl || undefined,
          });
        });
      });

    } catch (error) {
      console.error("Profile update failed:", error.name || "UpdateError");
      return res.status(500).json({ 
        status: "error", 
        message: "Profile update failed."
      });
    }
  };

  // Handle file upload if present
  if (req.files && req.files.picUpload) {
    const file = req.files.picUpload;

    if (!file.mimetype.startsWith("image/")) {
      return res.status(400).json({ 
        status: "error", 
        message: "Please upload an image file." 
      });
    }

    try {
      // Prepare upload source for Cloudinary
      let uploadSource;
      
      if (file.tempFilePath) {
        uploadSource = file.tempFilePath;
      } else {
        // Convert buffer to data URI
        const base64Data = file.data.toString('base64');
        uploadSource = `data:${file.mimetype};base64,${base64Data}`;
      }

      // Upload to Cloudinary
      const cloudinaryResult = await cloudinary.uploader.upload(uploadSource, {
        folder: "influencer_profiles",
        resource_type: "image",
        use_filename: true,
        unique_filename: false,
      });
      
      fileUrl = cloudinaryResult.secure_url;
      await performUpdate();
      
    } catch (cloudinaryErr) {
      console.error("Cloudinary upload failed:", cloudinaryErr.name || "UploadError");
      return res.status(500).json({ 
        status: "error", 
        message: "Image upload failed."
      });
    }
  } else {
    // No file to upload, proceed with update
    await performUpdate();
  }
});

// Optional: Add a route to get profile data
app.get("/profile/:emailid", requireRole(["influencer"], { owner: (req) => req.params.emailid }), (req, res) => {
  const { emailid } = req.params;
  
  if (!emailid) {
    return res.status(400).json({ 
      status: "error", 
      message: "Email ID is required." 
    });
  }

  const query = "SELECT * FROM iprofile WHERE emailid = ?";
  
  mysql.query(query, [emailid], (err, result) => {
    if (err) {
      console.error("Database error:", databaseError(err));
      return res.status(500).json({ 
        status: "error", 
        message: databaseError(err)
      });
    }

    if (result.length === 0) {
      return res.status(404).json({
        status: "error",
        message: "Profile not found.",
      });
    }

    res.json({
      status: "success",
      data: result[0]
    });
  });
});
app.get("/client-profile", client, (req, res) => {
  mysql.query(
    "SELECT emailid, name, city, state, org, mobile AS contact FROM cprofile WHERE emailid = ?",
    [req.user.email],
    (err, [profile] = []) => {
      if (err) return res.status(500).json({ message: databaseError(err) });
      if (!profile) return res.status(404).json({ message: "Profile not found." });
      res.json(profile);
    }
  );
});

// Client Profile Submit
app.post("/client-profile-submit", client, (req, res) => {
  const { name, city, state, org, contact } = req.body;
  const emailid = req.user.email;

  const query = `
        INSERT INTO cprofile (emailid, name, city, state, org, mobile)
        VALUES (?, ?, ?, ?, ?, ?)
    `;

  mysql.query(query, [emailid, name, city, state, org, contact], (err) => {
    if (err)
      return res.status(500).json({ status: "error", message: databaseError(err) });
    res.json({
      status: "success",
      message: "Client profile created successfully!",
    });
  });
});

// Client Profile Update
app.post("/client-profile-update", client, (req, res) => {
  const { name, city, state, org, contact } = req.body;
  const emailid = req.user.email;

  const query = `
        UPDATE cprofile 
        SET name = ?, city = ?, state = ?, org = ?, mobile = ?
        WHERE emailid = ?
    `;

  const params = [name, city, state, org, contact, emailid];

  mysql.query(query, params, (err) => {
    if (err)
      return res.status(500).json({ status: "error", message: databaseError(err) });
    res.json({
      status: "success",
      message: "Client profile updated successfully!",
    });
  });
});

app.post("/event-submit", influencer, (req, res) => {
  const { eventTitle, eventDate, eventTime, city, venue } = req.body;
  const email = req.user.email;

  // Validate required fields
  if (!email || !eventTitle || !eventDate || !eventTime || !city || !venue) {
    res.status(400).send("All fields are required.");
    return;
  }

  // SQL query to insert the event into the database
  const query = `
        INSERT INTO events (emailid, events, doe, tos, city, venue)
        VALUES (?, ?, ?, ?, ?, ?)
    `;
  mysql.query(
    query,
    [email, eventTitle, eventDate, eventTime, city, venue],
    (err) => {
      if (err) {
        res.status(500).send(databaseError(err));
      } else {
        res.send("Event posted successfully!");
      }
    }
  );
});

// Fetch events
app.get("/fetch-events", influencer, (req, res) => {
  const { type } = req.query;
  const email = req.user.email;

  const query =
    type === "upcoming"
      ? "SELECT * FROM events WHERE emailid = ? AND doe >= CURRENT_DATE()"
      : "SELECT * FROM events WHERE emailid = ? AND doe < CURRENT_DATE()";

  mysql.query(query, [email], (err, results) => {
    if (err) {
      res.status(500).send("Error fetching events.");
    } else {
      res.json(results);
    }
  });
});

// Delete event
app.delete("/delete-event", influencer, (req, res) => {
  const { recordid } = req.query;
  if (!recordid) {
    return res.status(400).send("Event ID is required.");
  }

  const query = "DELETE FROM events WHERE recordid = ? AND emailid = ?";
  mysql.query(query, [recordid, req.user.email], (err, result) => {
    if (err) return res.status(500).send("Error deleting event.");
    if (!result.affectedRows) return res.status(404).send("Event not found.");
    res.send("Event deleted successfully.");
  });
});

app.put("/update-event", influencer, (req, res) => {
  const { recordid, events, doe, tos, venue, city } = req.body;

  if (!recordid) {
    return res.status(400).json({ error: "recordid is required." });
  }

  // Build update fields dynamically
  let fields = [];
  let values = [];

  if (events) {
    fields.push("events = ?");
    values.push(events);
  }

  if (doe) {
    fields.push("doe = ?");
    values.push(doe);
  }
  if (tos) {
    fields.push("tos = ?");
    values.push(tos);
  }
  if (venue) {
    fields.push("venue = ?");
    values.push(venue);
  }
  if (city) {
    fields.push("city = ?");
    values.push(city);
  }

  if (fields.length === 0) {
    return res.status(400).json({ error: "No fields to update." });
  }

  const query = `
        UPDATE events
        SET ${fields.join(", ")}
        WHERE recordid = ? AND emailid = ?
    `;
  values.push(recordid, req.user.email);

  mysql.query(query, values, (err, result) => {
    if (err) {
      console.error("Database error:", databaseError(err));
      return res.status(500).json({ error: "Error updating event." });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: "Event not found." });
    }

    res.json({ message: "Event updated successfully." });
  });
});

// Fetch all users
app.get("/fetch-all", admin, (req, res) => {
  const query = "SELECT email, utype, status FROM users";
  mysql.query(query, (err, results) => {
    if (err) {
      res.status(500).send(databaseError(err));
    } else {
      res.json(results);
    }
  });
});

// Fetch influencers
app.get("/fetch-infl", admin, (req, res) => {
  const query = "SELECT * FROM iprofile";
  mysql.query(query, (err, results) => {
    if (err) {
      res.status(500).send(databaseError(err));
    } else {
      res.json(results);
    }
  });
});

app.get("/fetch-clients", admin, (req, res) => {
  const query = "SELECT * FROM cprofile";
  mysql.query(query, (err, results) => {
    if (err) {
      console.error("Error fetching client data:", databaseError(err));
      res.status(500).send(databaseError(err));
    } else {
      res.json(results);
    }
  });
});

app.get("/update-cities", client, function (req, resp) {
  let fields = req.query.field;

  // normalize to array
  if (!Array.isArray(fields)) {
    fields = fields ? [fields] : [];
  }

  let query = "SELECT DISTINCT city FROM iprofile WHERE city IS NOT NULL AND city <> ''";
  const params = [];

  if (req.user.demo) {
    query += " AND emailid IN (?)";
    params.push(creatorEmails);
  }

  if (fields.length > 0) {
    query += " AND (" + fields.map(() => "field LIKE ?").join(" OR ") + ")";
    params.push(...fields.map((field) => "%" + field + "%"));
  }

  mysql.query(query, params, function (err, resultJsonAry) {
    if (err != null) {
      resp.send(databaseError(err));
      return;
    } else {
      resp.send(resultJsonAry);
    }
  });
});

app.get("/api/client/dashboard-metrics", client, (req, res) => {
  const clientEmail = req.user.email;

  if (!clientEmail) {
    return res
      .status(400)
      .json({ status: "error", message: "Client email is required." });
  }

  // Using a single query to fetch client name and count saved influencers
  const query = `
        SELECT
            (SELECT name FROM cprofile WHERE emailid = ?) AS clientName,
            (SELECT COUNT(*) FROM savedinfluencers WHERE cemail = ?${req.user.demo ? " AND iemail IN (?)" : ""}) AS savedInfluencerCount
    `;

  const params = [clientEmail, clientEmail];
  if (req.user.demo) params.push(creatorEmails);
  mysql.query(query, params, (err, results) => {
    if (err) {
      console.error("Error fetching dashboard metrics from DB:", databaseError(err));
      return res.status(500).json({
        status: "error",
        message: "Internal server error: Could not fetch dashboard metrics.",
      });
    }

    // The result will be an array with one object containing the subquery results
    const data = results[0];
    const clientName = data.clientName || "Client"; // Default if no client profile
    const savedInfluencerCount = data.savedInfluencerCount || 0;

    // Active Collaborations (Placeholder as requested)
    const activeCampaigns = 0;

    res.status(200).json({
      clientName: clientName,
      savedInfluencerCount: savedInfluencerCount,
      activeCampaigns: activeCampaigns,
      message: "Dashboard metrics fetched successfully.",
    });
  });
});

app.get("/search-influencers", client, (req, res) => {
  const { category, location, name } = req.query;

  let query = "SELECT *, picpath AS pic FROM iprofile WHERE 1=1";
  const params = [];

  if (req.user.demo) {
    query += " AND emailid IN (?)";
    params.push(creatorEmails);
  }

  if (category) {
    query += " AND field LIKE ?";
    params.push(`%${category}%`);
  }
  if (location) {
    query += " AND city = ?";
    params.push(location);
  }
  if (name) {
    query += " AND name LIKE ?";
    params.push(`%${name}%`);
  }

  mysql.query(query, params, (err, results) => {
    if (err) {
      res.status(500).send(databaseError(err));
    } else {
      res.json(results);
    }
  });
});

app.post("/api/send-contact-email", client, rateLimit(10, 15 * 60 * 1000), async (req, res) => {
  const { to, subject, text } = req.body; // 'to' is the influencer's email, 'subject' and 'text' are pre-filled

  if (typeof to !== "string" || typeof subject !== "string" || typeof text !== "string" || !to || !subject || !text || subject.length > 200 || text.length > 5000) {
    return res.status(400).json({
      message: "Missing required email fields: to, subject, or text.",
    });
  }

  const mailOptions = {
    to: to, // Influencer's email
    subject: subject,
    text: text,
  };

  try {
    const [[creator]] = await db.execute(
      "SELECT emailid FROM iprofile WHERE emailid = ?", [to]
    );
    if (!creator) return res.status(404).json({ message: "Creator not found." });
    if (configureAuth.isDemoEmail(creator.emailid)) {
      return res.status(200).json({ message: "This demo profile doesn't receive email." });
    }
    if (!mailer.configured) {
      return res.status(503).json({ message: "Email delivery is unavailable." });
    }
    mailOptions.to = { address: creator.emailid };
    await mailer.send(mailOptions);

    res.status(200).json({ message: "Email sent successfully!" });
  } catch (error) {
    console.error("Contact email delivery failed:", error.code || error.name);
    res
      .status(500)
      .json({ message: "Failed to send email." });
  }
});

app.post("/api/save-influencer", client, (req, res) => {
  const { iemail } = req.body;
  const cemail = req.user.email;

  // Validate input
  if (!cemail || !iemail) {
    return res.status(400).json({
      status: "error",
      message: "Client email and influencer email are required.",
    });
  }

  // Check if influencer exists
  const checkInfluencerQuery = "SELECT emailid FROM iprofile WHERE emailid = ?";
  mysql.query(checkInfluencerQuery, [iemail], (err, results) => {
    if (err) {
      return res.status(500).json({
        status: "error",
        message: "Database error while checking influencer.",
        details: databaseError(err),
      });
    }

    if (results.length === 0) {
      return res.status(404).json({
        status: "error",
        message: "Influencer not found.",
      });
    }

    // Insert into savedinfluencers table
    const insertQuery =
      "INSERT INTO savedinfluencers (cemail, iemail) VALUES (?, ?)";
    mysql.query(insertQuery, [cemail, iemail], (err, result) => {
      if (err) {
        // Check if it's a duplicate entry error
        if (err.code === "ER_DUP_ENTRY") {
          return res.status(200).json({
            status: "info",
            message: "Influencer already saved.",
          });
        }
        return res.status(500).json({
          status: "error",
          message: "Failed to save influencer.",
          details: databaseError(err),
        });
      }

      res.status(201).json({
        status: "success",
        message: "Influencer saved successfully.",
      });
    });
  });
});

// GET /api/get-saved-influencers - Get all saved influencers for a client
app.get("/api/get-saved-influencers", client, (req, res) => {
  const cemail = req.user.email;

  if (!cemail) {
    return res.status(400).json({
      status: "error",
      message: "Client email is required.",
    });
  }

  const query = `
        SELECT 
            i.emailid,
            i.name,
            i.gender,
            i.dob,
            i.address,
            i.city,
            i.contact,
            i.field,
            i.insta,
            i.youtube,
            i.otherinfo,
            i.picpath as pic,
            s.saved_at
        FROM savedinfluencers s
        JOIN iprofile i ON s.iemail = i.emailid
        WHERE s.cemail = ?
        ${req.user.demo ? "AND s.iemail IN (?)" : ""}
        ORDER BY s.saved_at DESC
    `;

  const params = [cemail];
  if (req.user.demo) params.push(creatorEmails);
  mysql.query(query, params, (err, results) => {
    if (err) {
      return res.status(500).json({
        status: "error",
        message: "Failed to retrieve saved influencers.",
        details: databaseError(err),
      });
    }

    res.json(results);
  });
});

// DELETE /api/remove-saved-influencer - Remove a saved influencer
app.delete("/api/remove-saved-influencer", client, (req, res) => {
  const { iemail } = req.body;
  const cemail = req.user.email;

  if (!cemail || !iemail) {
    return res.status(400).json({
      status: "error",
      message: "Client email and influencer email are required.",
    });
  }

  const deleteQuery =
    "DELETE FROM savedinfluencers WHERE cemail = ? AND iemail = ?";
  mysql.query(deleteQuery, [cemail, iemail], (err, result) => {
    if (err) {
      return res.status(500).json({
        status: "error",
        message: "Failed to remove influencer.",
        details: databaseError(err),
      });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({
        status: "info",
        message: "Influencer not found in saved list.",
      });
    }

    res.json({
      status: "success",
      message: "Influencer removed successfully.",
    });
  });
});

// Additional endpoint to check if an influencer is saved
app.get("/api/check-saved-influencer", client, (req, res) => {
  const { iemail } = req.query;
  if (req.user.demo && !creatorEmails.includes(iemail)) return res.json({ saved: false });
  const cemail = req.user.email;

  if (!cemail || !iemail) {
    return res.status(400).json({
      status: "error",
      message: "Client email and influencer email are required.",
    });
  }

  const query =
    "SELECT COUNT(*) as count FROM savedinfluencers WHERE cemail = ? AND iemail = ?";
  mysql.query(query, [cemail, iemail], (err, results) => {
    if (err) {
      return res.status(500).json({
        status: "error",
        message: "Database error.",
        details: databaseError(err),
      });
    }

    res.json({
      saved: results[0].count > 0,
    });
  });
});

for (const [route, query, message] of [
  ["/block-process", "UPDATE users SET status = 0 WHERE email = ?", "User blocked successfully."],
  ["/resume-process", "UPDATE users SET status = 1 WHERE email = ?", "User resumed successfully."],
  ["/delete-process", "DELETE FROM users WHERE email = ?", "User deleted successfully."],
]) {
  app.post(route, admin, async (req, res, next) => {
    const { email } = req.body;
    if (typeof email !== "string" || !email) return res.status(400).send("Email is required.");
    let connection;
    try {
      connection = await db.getConnection();
      await connection.beginTransaction();
      const [result] = await connection.execute(query, [email]);
      if (route !== "/resume-process") {
        await connection.execute("DELETE FROM auth_sessions WHERE email = ? AND role <> 'Admin'", [email]);
        await connection.execute("DELETE FROM auth_password_resets WHERE email = ?", [email]);
      }
      await connection.commit();
      if (!result.affectedRows) return res.status(404).send("User not found.");
      res.send(message);
    } catch (error) {
      if (connection) await connection.rollback();
      next(error);
    } finally {
      if (connection) connection.release();
    }
  });
}

app.get("/healthz", async (req, res) => {
  try {
    await db.query({ sql: "SELECT 1", timeout: 3000 });
    res.sendStatus(200);
  } catch {
    res.sendStatus(503);
  }
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ message: "Invalid request." });
  }
  console.error("Request failed:", error.code || error.name);
  res.status(500).json({ message: "The request could not be completed." });
});

let server;
let shuttingDown = false;
function shutdown(exitCode) {
  if (shuttingDown) return;
  shuttingDown = true;
  const deadline = setTimeout(() => process.exit(1), 20000);
  deadline.unref();
  const closePool = () => mysql.end((error) => {
    clearTimeout(deadline);
    if (error) console.error("Database pool could not close cleanly.");
    process.exitCode = error ? 1 : exitCode;
  });
  if (server?.listening) server.close(closePool);
  else closePool();
}

process.on("SIGTERM", () => shutdown(0));
process.on("SIGINT", () => shutdown(0));

initialize().then(() => {
  if (shuttingDown) return;
  server = app.listen(PORT, "0.0.0.0", () => console.log(`Server listening on port ${PORT}`));
  server.on("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? "HTTP port is already in use." : "HTTP server could not start.");
    shutdown(1);
  });
}).catch((error) => {
  if (shuttingDown) return;
  console.error(`Authentication setup failed. ${databaseError(error)}`);
  shutdown(1);
});
