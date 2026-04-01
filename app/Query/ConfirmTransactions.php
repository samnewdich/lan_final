<?php
namespace NewdichApp\Query;

use NewdichDto\AnsofraDto;
use NewdichSchema\Migration;
use NewdichSchema\Platform;
use NewdichSchema\Settings;

class ConfirmTransactions {

    private $dto;
    private $table = Platform::USERS_TABLE;
    private $marchant_code = Settings::MARCHANT_CODE;
    //private $table = "users";
    //private $marchant_code = "2769322892";

    public function __construct(AnsofraDto $dto = null) {
        $this->dto = $dto;
    }

    public function process(): array {

        $payload = [
            "marchant_code" => $this->marchant_code
        ];

        $ch = curl_init();

        curl_setopt_array($ch, [
            CURLOPT_URL => "https://lan.newdich.tech/api/confirmtransactions",
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_TIMEOUT => 60,
            CURLOPT_HTTPHEADER => [
                "Content-Type: application/json"
            ],
            CURLOPT_POSTFIELDS => json_encode($payload),
        ]);

        $response = curl_exec($ch);
        $err = curl_error($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);

        curl_close($ch);


        //return $this->success($response);

        // Error checks now actually run
        if ($err) {
            return $this->fail("cURL Error: " . $err);
        }

        if ($httpCode !== 200) {
            return $this->fail("HTTP Error: " . $httpCode);
        }

        $res = json_decode($response, true);

        if (!$this->isValid($res)) {
            return $this->fail("Invalid API response");
        }

        if ($res["status"] !== "success") {
            return $res;
        }

        $users = $res["response"]["users"] ?? [];

        if (empty($users)) {
            return $this->success("No transactions to update");
        }

        $migration = new Migration(null, $this->table);

        $updated = 0;
        $arr = [];

        for($i=0; $i < count($users); $i++){
            
            $condition = [
                "email" => $users[$i]["email"],
                "marchant_code" => $this->marchant_code
            ];

            $dataToUpdate = [
                "has_table_been_updated_locally" => "yes",
                "sub_status" => $users[$i]["sub_status"] ?: "",
                "expires_at" => $users[$i]["expires_at"] ?: ""
            ];

            $arr[] = $dataToUpdate;

            $edit = $migration->edit($dataToUpdate, $condition);
            /*$editor = json_decode($edit, true);
            if($editor["status"] ==="success"){
                $updated++;
            }
            */
        }

        return $this->success($arr);


        return $this->success([
            "total_received" => count($users),
            "updated_successfully" => $updated
        ]);
    }

    private function success($data): array {
        return [
            "status" => "success",
            "response" => $data
        ];
    }

    private function fail(string $msg): array {
        return [
            "status" => "failed",
            "response" => $msg
        ];
    }

    private function isValid($data): bool {
        return is_array($data) && isset($data["status"]);
    }
}
?>