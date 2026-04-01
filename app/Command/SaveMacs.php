<?php
namespace NewdichApp\Command;
use NewdichDto\AnsofraDto;
use NewdichSchema\Migration;
use NewdichSchema\Platform;
use NewdichSchema\Settings;

class SaveMacs{
    private $dto;
    private $marchant_code = Settings::MARCHANT_CODE;
    private $table = Platform::MACS_TABLE;

    public function __construct(AnsofraDto $dto){
        $this->dto = $dto;
    }

    public function process(){
        //check first
        $condition = ["marchant_code"=>$this->marchant_code];
        $check = ["allmacs" => $this->dto->allmacs];
        $newMigration = new Migration(null, $this->table);
        $get = $newMigration->get($condition, 0, 1);
        $getDec = json_decode($get, true);
        if($getDec["status"] ==="success"){
            //just update
            $edit = $newMigration->edit($check, $condition);
            return $edit;
        }
        else{
            //insert
            $saveData = [
                "allmacs" => $this->dto->allmacs,
                "marchant_code"=>$this->marchant_code
            ];
            $save = $newMigration->saveUnique("marchant_code", $this->marchant_code, $saveData);
            return $save;
        }
    }
}
?>