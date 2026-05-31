const joinForm =
    document.getElementById(
        "joinForm"
    );

joinForm.addEventListener(
    "submit",
    (e) => {

        e.preventDefault();

        const userName =
            document.getElementById(
                "userName"
            ).value;

        const roomId =
            document.getElementById(
                "roomId"
            ).value;

        localStorage.setItem(
            "userName",
            userName
        );

        localStorage.setItem(
            "roomId",
            roomId
        );

        window.location.href =
            "meet.html";

    }
);