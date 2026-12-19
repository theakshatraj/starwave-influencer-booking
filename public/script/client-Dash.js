// script/client-Dash.js

const app = angular.module("clientApp", []); // Ensure this module name matches your HTML ng-app
app.controller("ClientController", function ($scope, $http) {
    $scope.clientEmail = window.starwaveUser.email;

    // Initialize dashboard data with default/placeholder values
    $scope.clientName = "Client";
    $scope.savedInfluencerCount = 0;
    $scope.activeCampaigns = 0;

    $scope.passwordData = { currentPassword: "", newPassword: "", confirmPassword: "" };
    $scope.updating = false;

    $scope.updatePassword = function () {
        const { currentPassword, newPassword, confirmPassword } = $scope.passwordData;
        if (!currentPassword || newPassword !== confirmPassword || newPassword.length < 12 || new TextEncoder().encode(newPassword).length > 72) {
            return alert("Enter your current password and a matching new password of at least 12 characters and at most 72 bytes.");
        }

        $scope.updating = true;
        $http.post("/updatePwd", { oldPwd: currentPassword, newPwd: newPassword, conPwd: confirmPassword })
            .then(function () {
                alert("Password updated. Sign in again with your new password.");
                window.location.assign("/");
            })
            .catch(function (error) {
                alert(error.data?.message || error.data || "Unable to update your password.");
            })
            .finally(function () {
                $scope.updating = false;
            });
    };

    // Function to fetch dynamic dashboard metrics from the backend (assuming this uses GET and expects JSON)
    $scope.fetchDashboardMetrics = function() {
        $http.get('/api/client/dashboard-metrics')
        .then(function(response) {
            // Assuming this endpoint *does* return JSON as previously discussed
            $scope.savedInfluencerCount = response.data.savedInfluencerCount || 0;
            $scope.activeCampaigns = response.data.activeCampaigns || 0;
            $scope.clientName = response.data.clientName || "Client";
        })
        .catch(function(error) {
            console.error("Error fetching dashboard metrics:", error);
            $scope.savedInfluencerCount = "N/A";
            $scope.activeCampaigns = "N/A";
            $scope.clientName = "Guest";
        });
    };

    $scope.fetchDashboardMetrics();
});

function togglePasswordVisibility(fieldId, iconElement) {
    const passwordField = document.getElementById(fieldId);
    const icon = iconElement.querySelector('i'); // This gets the <i> tag inside the clicked span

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
