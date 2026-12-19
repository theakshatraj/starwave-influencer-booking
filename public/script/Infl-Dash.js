// AngularJS Application
var app = angular.module('influencerApp', []);

app.controller('InfluencerController', function($scope, $http) {
    $scope.inflEmail = window.starwaveUser.email;
    
    $scope.inflName = 'Influencer';
    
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

});

// jQuery for additional functionality (keeping existing jQuery code)
$(document).ready(function() {
    // Any additional jQuery functionality can go here
    
    // Example: Form validation enhancement
    $('#settingModal').on('hidden.bs.modal', function () {
        // Clear any validation messages when modal is closed
        $('.form-control').removeClass('is-invalid');
    });
    
    // Example: Event form submission (if needed)
    $('#eventForm').on('submit', function(e) {
        // Add any additional validation or processing here
        console.log('Event form submitted');
    });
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