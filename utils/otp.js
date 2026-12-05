const twilio = require('twilio');

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

const generateOTP = () => String(Math.floor(100000 + Math.random() * 900000));

const sendOTP = async (phoneNumber, otp) => {
  await client.messages.create({
    body: `Your MzansiBeats verification code is: ${otp}. Valid for 10 minutes.`,
    from: process.env.TWILIO_PHONE_NUMBER,
    to: phoneNumber,
  });
};

module.exports = { generateOTP, sendOTP };
