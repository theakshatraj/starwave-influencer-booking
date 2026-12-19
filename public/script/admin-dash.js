// script/admin-dash.js

const app = angular.module("adminApp", []); 
app.controller("AdminController", function ($scope, $window) {
   
    $scope.adminEmail = window.starwaveUser.email;
    $scope.adminName = "Admin";

    $scope.totalUsers = "1,200";
    $scope.totalInfluencers = "350";
    $scope.totalRevenue = "$15,000";

    $scope.activeSection = 'overview'; 

    $scope.setActiveSection = function(section) {
        $scope.activeSection = section;
       
    };

    const hash = $window.location.hash.substring(1); // Remove '#'
    if (hash && ['overview', 'users', 'influencers'].includes(hash)) {
        $scope.activeSection = hash;
    }

});