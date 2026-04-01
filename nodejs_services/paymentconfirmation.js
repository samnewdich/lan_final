const ENDPOINT = "http://192.168.200.1:8080/newdichlan/ansofra/api/confirmtransactions";

const sendRequest = async () => {
  try {
    const response = await fetch(ENDPOINT);
    const data = await response.json();
    console.log("Response:", data);
  } catch (error) {
    console.error("Error:", error.message);
  }
};

sendRequest();
setInterval(sendRequest, 5000);