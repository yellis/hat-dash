$(document).ready(function () {

    var $currentScore = $('.js-current-score');
    var $highScore = $('.js-high-score');
    var $highScoreContainer = $('.js-high-score-container');

    var gameState = {
        lastSurrentScoreText: "",
        numStartedSession: 0,
        numFinishedSession: 0,
        currentAuthKey: "",
        pendingGameStartedAt: null,
        pendingGameEnd: false,
        currentStartedAt: null
    }

    var setCurrentScore = function (score) {
        if (score !== gameState.lastSurrentScoreText) {
            $currentScore.text(score);
            gameState.lastSurrentScoreText = score;
        }
        return true;
    }

    var setHighScore = function (score) {
        if (score > 0) {
            $highScore.text(score);
            $highScoreContainer.show();
        } else {
            $highScoreContainer.hide();
        }
        return true;
    }

    // removed: sendNewGameRequest - set gameState auth key, startedAt info
    var sendNewGameRequest = function (startedAt) {
        // removed post to hat-dash/start, getting back auth key
    };

    var gameStarted = function () {
        gameState.currentStartedAt = Date.now();
        gameState.numStartedSession++;
        $('body').trigger("gameStarted", { startedAt: gameState.currentStartedAt });
        if (gameState.pendingGameEnd) {
            // in case where they start another game right away, dont send another request while the end request is being processed
            // most likely that the end request gets there first, but dont want to risk the start request overwriting the auth for the old game
            // in this case, the new game request will be sent when the end game request is completed
            gameState.pendingGameStartedAt = gameState.currentStartedAt;
        } else {
            // removed sendNewGameRequest(gameState.currentStartedAt); 
        }       
    }

    var gameEnded = function (startedAt, totalJumps) {
        var durationMs = Date.now() - gameState.currentStartedAt;
        $('body').trigger("gameEnded", { startedAt: gameState.currentStartedAt, runningTime: durationMs, totalJumps: totalJumps });
        gameState.numFinishedSession++;
        gameState.pendingGameEnd = true;

        // removed store all authKeys from finished game locally
        // removed: post to hat-dash/end sending in stats, getting back leaderboard to display
    }

    // start the whole thing up
    setCurrentScore("00000");

    var fns = {
        setCurrentScore: setCurrentScore,
        setHighScore: setHighScore,
        gameEnded: gameEnded,
        gameStarted: gameStarted
    }

    new Runner('.interstitial-wrapper', null, fns);
});

$(document).ready(function () {
    const startGame = function () {
        $('.js-start').hide();
        $('.scores').show();
        $(".interstitial-wrapper").toggleClass("bb bc-orange-200", true)
    };

    document.onkeydown = function (evt) {
        evt = evt || window.event;
        if (evt.keyCode == 32 || evt.keyCode == 38) { // space or up arrow
            startGame();
        } else if (evt.keyCode == 27) { // escape
            $('body').trigger("gameClose");
        }
    };

    if (('ontouchstart' in window) || window.DocumentTouch && document instanceof DocumentTouch) {
        var controller = $('.runner-container').get(0);
        controller.addEventListener("touchend", function () { startGame(); }, false);
    }
});
