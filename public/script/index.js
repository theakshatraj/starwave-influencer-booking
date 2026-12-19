$(document).ready(function () {
    const dashboards = {
        Admin: "/admin-dash.html",
        Client: "/client-Dash.html",
        influencer: "/Infl-Dash.html"
    };

    function goToDashboard(response) {
        window.location.assign(dashboards[response.role] || "/");
    }

    function showAuthError(response) {
        alert(response.responseJSON?.message || "Unable to continue. Try again.");
    }

    $.getJSON("/auth/demo").done(function (config) {
        if (config.enabled) $("#tryDemo").prop("hidden", false);
    });

    $("[data-demo-role]").click(function () {
        const buttons = $("[data-demo-role]").prop("disabled", true);
        $.post("/auth/demo", { role: this.dataset.demoRole })
            .done(goToDashboard)
            .fail(showAuthError)
            .always(() => buttons.prop("disabled", false));
    });

    $("#signupBtn").click(function () {
        const email = $("#signupEmail").val();
        const pwd = $("#signupPwd").val();
        const role = $("#signupRole").val();
        if (!email || !pwd || !role) return alert("Please fill all fields.");
        $.post("/signup-process", { txtEmail: email, pwd, combo: role })
            .done(goToDashboard)
            .fail(showAuthError);
    });

    $("#loginBtn").click(function () {
        const email = $("#loginEmail").val();
        const pwd = $("#loginPwd").val();
        if (!email || !pwd) return alert("Please enter your email and password.");
        $.post("/login-process", { txtEmaill: email, txtPwd: pwd })
            .done(goToDashboard)
            .fail(showAuthError);
    });
  function renderCreators(creators) {
    const grid = $("#creators-grid");
    grid.empty();
    creators.forEach(function(c) {
      const category = typeof c.category === "string" ? c.category : "";
      const name = c.name || "Creator";
      const item = $(`
      <div class="col-lg-3 col-md-4 col-sm-6 creator-item">
        <div class="creator-card">
          <div class="creator-image">
            <img class="img-fluid" />
          </div>
          <div class="creator-info">
            <h5 class="creator-name"></h5>
            <span class="creator-category"></span>
          </div>
        </div>
      </div>`).attr("data-category", category);
      item.find(".creator-name").text(name);
      item.find(".creator-category").text(category.charAt(0).toUpperCase() + category.slice(1));
      const img = item.find("img")[0];
      img.onerror = () => useDefaultProfileImage(img);
      img.alt = c.alt || name;
      img.src = profileImageUrl(c.image);
      grid.append(item);
    });
  }
  $.getJSON("/data/creators.json").done(function(data){
    renderCreators(data);
    filterCreators("all");
  });
  // --- Creator Filter Logic ---

  // Function to filter creators
  function filterCreators(category) {
    const creatorItems = $(".creator-item");

    creatorItems.each(function () {
      const itemCategory = $(this).data("category"); // Get data-category from each item
      if (category === "all" || itemCategory === category) {
        $(this).show(); // Show if it matches the category or if "all" is selected
      } else {
        $(this).hide(); // Hide otherwise
      }
    });
  }

  // Event listener for filter buttons (All, Fashion, Travel, etc.)
  $(".filter-btn").click(function () {
    $(".filter-btn").removeClass("active"); // Remove active class from all buttons
    $(this).addClass("active"); // Add active class to the clicked button

    const category = $(this).data("category"); // Get the category from the data-category attribute
    filterCreators(category); // Call the filter function
  });

  // Event listener for footer links
  $(".creator-filter-link").click(function (e) {
    e.preventDefault(); // Prevent default link behavior (like jumping to #creators without filtering)

    const category = $(this).data("filter"); // Get the category from data-filter attribute
    filterCreators(category); // Apply the filter

    // Scroll to the creators section smoothly
    $("html, body").animate(
      {
        scrollTop: $("#creators").offset().top,
      },
      800 // Scroll duration in milliseconds
    );

    // Update the active state on the filter buttons in the creators section
    $(".filter-btn").removeClass("active");
  $(`.filter-btn[data-category="${category}"]`).addClass("active");
  });

  

  // --- Contact Form Submission Handler ---
  $("#contactForm").submit(function (event) {
    event.preventDefault(); // Prevent default form submission

    const name = $("#contactName").val().trim();
    const email = $("#contactEmail").val().trim();
    const message = $("#contactMessage").val().trim();

    if (!name || !email || !message) {
      alert("Please fill in all fields.");
      return;
    }

    // Basic email format validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      alert("Please enter a valid email address.");
      return;
    }

    // Disable button and show loading text
    $("#sendMessageBtn").prop("disabled", true).text("Sending...");

    // Send data to your server using a POST request
    $.post("/send-message", { name, email, message })
      .done(function (resp) {
        alert(resp); // Show success or error message from the server
        if (resp.includes("successfully")) {
          $("#contactForm")[0].reset(); // Clear the form on success
        }
      })
      .fail(function (jqXHR, textStatus, errorThrown) {
        alert("Failed to send message. Please try again later.");
        console.error("AJAX Error:", textStatus, errorThrown, jqXHR.responseText);
      })
      .always(function () {
        // Re-enable button and restore original text regardless of success or failure
        $("#sendMessageBtn").prop("disabled", false).text("Send Message");
      });
    });

    $("#forgotPwdLink").click(function(){ $("#forgotPasswordModal").modal("show"); });
    $("#forgotSubmitBtn").click(function(){
        const email = $("#forgotEmail").val().trim();
        if (!email) { alert("Enter email"); return; }
        $.post("/auth/forgot-password", { email })
            .done(function(resp){ alert(resp.message || "Reset link sent"); $("#forgotPasswordModal").modal("hide"); })
            .fail(function(jq){ alert(jq.responseJSON && jq.responseJSON.message ? jq.responseJSON.message : "Failed to send reset link"); });
    });
    
});

// Custom Typewriter Function for Hero Section
window.addEventListener("load", function () {
  const heroTitle = document.querySelector(".hero-title");
  // Store the full text and clear the element for typing animation
  const originalText = heroTitle.textContent;
  heroTitle.textContent = ""; // Clear the text initially

  // Function to simulate typing
  function typeWriter(element, text, speed) {
    let i = 0;
    function type() {
      if (i < text.length) {
        element.textContent += text.charAt(i);
        i++;
        setTimeout(type, speed);
      }
    }
    type(); // Start the typing
  }

  // Call the typewriter function after a short delay (optional, for effect)
  setTimeout(() => {
    typeWriter(heroTitle, originalText, 70); // 70ms per character for typing speed
  }, 500); // Start typing after 0.5 seconds
});

function togglePasswordVisibility(fieldId, iconElement) {
  const passwordField = document.getElementById(fieldId);
  const icon = iconElement.querySelector('i');

  if (passwordField.type === 'password') {
    passwordField.type = 'text';
    icon.classList.remove('fa-eye');
    icon.classList.add('fa-eye-slash');
  } else {
    passwordField.type = 'password';
    icon.classList.remove('fa-eye-slash');
    icon.classList.add('fa-eye');
  }
}
